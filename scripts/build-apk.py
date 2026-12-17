#!/usr/bin/env python3
"""
Builds a standalone, self-contained, zipaligned, signed Android APK for Mwalimu Hub.
Bundles the compiled Mwalimu Hub web assets (`dist/` -> `assets/www/`) directly
inside the APK and serves them locally over a secure WebViewClient origin
(`https://app.mwalimuhub.hub/`) so the app launches directly into Mwalimu Hub
with zero AI Studio mirrors or Google sign-in prompts.
"""

from __future__ import annotations

import base64
import hashlib
import shutil
import struct
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_PACKAGE = "app.mwalimuhub.hub"
APP_HOST = "app.mwalimuhub.hub"
APP_ENTRY_URL = f"https://{APP_HOST}/"
APP_NAME = "Mwalimu Hub"
APP_VERSION = "1.0.0"
APP_VERSION_CODE = 10000


def uleb128(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value != 0:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            break
    return bytes(out)


def sleb128(value: int) -> bytes:
    out = bytearray()
    more = True
    while more:
        byte = value & 0x7F
        value >>= 7
        if (value == 0 and (byte & 0x40) == 0) or (value == -1 and (byte & 0x40) != 0):
            more = False
        else:
            byte |= 0x80
        out.append(byte)
    return bytes(out)


def encode_utf16_pool(strings: list[str]) -> bytes:
    encoded_entries = []
    offsets = []
    cursor = 0
    for s in strings:
        offsets.append(cursor)
        raw = s.encode("utf-16-le")
        char_len = len(raw) // 2
        if char_len >= 0x8000:
            raise ValueError("String too long for UTF-16 pool")
        entry = struct.pack("<H", char_len) + raw + b"\x00\x00"
        encoded_entries.append(entry)
        cursor += len(entry)

    string_data = b"".join(encoded_entries)
    while len(string_data) % 4 != 0:
        string_data += b"\x00"

    string_count = len(strings)
    header_size = 28
    strings_start = header_size + 4 * string_count
    total_size = strings_start + len(string_data)

    chunk_header = struct.pack(
        "<HHIIIIII",
        0x0001,
        header_size,
        total_size,
        string_count,
        0,
        0,
        strings_start,
        0,
    )
    offset_table = struct.pack(f"<{string_count}I", *offsets) if string_count else b""
    return chunk_header + offset_table + string_data


def build_resources_arsc() -> bytes:
    global_pool = encode_utf16_pool(["res/mipmap-xxhdpi-v4/ic_launcher.png"])
    type_pool = encode_utf16_pool(["mipmap"])
    key_pool = encode_utf16_pool(["ic_launcher"])

    type_spec = struct.pack(
        "<HHIBBBBI",
        0x0202,
        16,
        20,
        1,
        0,
        0,
        0,
        1,
    ) + struct.pack("<I", 0)

    config = struct.pack("<I", 64) + (b"\x00" * 60)
    entries_start = 84 + 4
    entry_data = struct.pack("<HHI", 8, 0, 0) + struct.pack("<HBBI", 8, 0, 0x03, 0)
    type_chunk_size = entries_start + len(entry_data)
    type_chunk = (
        struct.pack(
            "<HHIBBBBII",
            0x0201,
            84,
            type_chunk_size,
            1,
            0,
            0,
            0,
            1,
            entries_start,
        )
        + config
        + struct.pack("<I", 0)
        + entry_data
    )

    pkg_header_size = 288
    pkg_name = APP_PACKAGE.encode("utf-16-le")[:254]
    pkg_name_padded = pkg_name + b"\x00" * (256 - len(pkg_name))
    type_strings_offset = pkg_header_size
    key_strings_offset = type_strings_offset + len(type_pool)
    pkg_body = type_pool + key_pool + type_spec + type_chunk
    pkg_total_size = pkg_header_size + len(pkg_body)

    pkg_chunk = (
        struct.pack("<HHII", 0x0200, pkg_header_size, pkg_total_size, 0x7F)
        + pkg_name_padded
        + struct.pack("<IIIII", type_strings_offset, 1, key_strings_offset, 1, 0)
        + pkg_body
    )

    table_size = 12 + len(global_pool) + len(pkg_chunk)
    return struct.pack("<HHII", 0x0002, 12, table_size, 1) + global_pool + pkg_chunk


def build_android_manifest_axml() -> bytes:
    attr_res_ids = [
        ("theme", 0x01010000),
        ("label", 0x01010001),
        ("icon", 0x01010002),
        ("name", 0x01010003),
        ("exported", 0x01010010),
        ("minSdkVersion", 0x0101020C),
        ("versionCode", 0x0101021B),
        ("versionName", 0x0101021C),
        ("targetSdkVersion", 0x01010270),
        ("allowBackup", 0x01010280),
        ("usesCleartextTraffic", 0x010104EC),
    ]

    strings: list[str] = [name for name, _ in attr_res_ids]
    str_map: dict[str, int] = {s: i for i, s in enumerate(strings)}

    def intern(val: str) -> int:
        if val not in str_map:
            str_map[val] = len(strings)
            strings.append(val)
        return str_map[val]

    ANDROID_NS_PREFIX = "android"
    ANDROID_NS_URI = "http://schemas.android.com/apk/res/android"
    NO_NS = 0xFFFFFFFF

    s_ns_prefix = intern(ANDROID_NS_PREFIX)
    s_ns_uri = intern(ANDROID_NS_URI)
    s_manifest = intern("manifest")
    s_package = intern("package")
    s_pkg_val = intern(APP_PACKAGE)
    s_ver_name = intern(APP_VERSION)
    s_uses_sdk = intern("uses-sdk")
    s_uses_perm = intern("uses-permission")
    s_perm_net = intern("android.permission.INTERNET")
    s_perm_state = intern("android.permission.ACCESS_NETWORK_STATE")
    s_app = intern("application")
    s_app_name = intern(APP_NAME)
    s_activity = intern("activity")
    s_act_cls = intern(f"{APP_PACKAGE}.MainActivity")
    s_intent_filter = intern("intent-filter")
    s_action = intern("action")
    s_act_main = intern("android.intent.action.MAIN")
    s_category = intern("category")
    s_cat_launcher = intern("android.intent.category.LAUNCHER")

    string_pool_chunk = encode_utf16_pool(strings)
    res_map_chunk = struct.pack(
        f"<HHI{len(attr_res_ids)}I",
        0x0180,
        8,
        8 + 4 * len(attr_res_ids),
        *[rid for _, rid in attr_res_ids],
    )

    xml_chunks: list[bytes] = []

    def ns_start(prefix_idx: int, uri_idx: int, line: int) -> None:
        xml_chunks.append(
            struct.pack("<HHIIIII", 0x0100, 16, 24, line, 0xFFFFFFFF, prefix_idx, uri_idx)
        )

    def ns_end(prefix_idx: int, uri_idx: int, line: int) -> None:
        xml_chunks.append(
            struct.pack("<HHIIIII", 0x0101, 16, 24, line, 0xFFFFFFFF, prefix_idx, uri_idx)
        )

    def elem_start(name_idx: int, attrs: list[tuple[int, int, int, int, int]], line: int) -> None:
        attr_bytes = b"".join(
            struct.pack("<IIIHBBI", ns, a_name, raw_v, 8, 0, dtype, dval)
            for ns, a_name, raw_v, dtype, dval in attrs
        )
        total = 16 + 20 + len(attr_bytes)
        header = struct.pack("<HHII", 0x0102, 16, total, line) + struct.pack("<I", 0xFFFFFFFF)
        ext = struct.pack(
            "<IIHHHHHH",
            0xFFFFFFFF,
            name_idx,
            20,
            20,
            len(attrs),
            0,
            0,
            0,
        )
        xml_chunks.append(header + ext + attr_bytes)

    def elem_end(name_idx: int, line: int) -> None:
        xml_chunks.append(
            struct.pack("<HHIIIII", 0x0103, 16, 24, line, 0xFFFFFFFF, 0xFFFFFFFF, name_idx)
        )

    TYPE_REF = 0x01
    TYPE_STR = 0x03
    TYPE_INT = 0x10
    TYPE_BOOL = 0x12

    ns_start(s_ns_prefix, s_ns_uri, 2)

    elem_start(
        s_manifest,
        [
            (s_ns_uri, str_map["versionCode"], 0xFFFFFFFF, TYPE_INT, APP_VERSION_CODE),
            (s_ns_uri, str_map["versionName"], s_ver_name, TYPE_STR, s_ver_name),
            (NO_NS, s_package, s_pkg_val, TYPE_STR, s_pkg_val),
        ],
        2,
    )

    elem_start(
        s_uses_sdk,
        [
            (s_ns_uri, str_map["minSdkVersion"], 0xFFFFFFFF, TYPE_INT, 24),
            (s_ns_uri, str_map["targetSdkVersion"], 0xFFFFFFFF, TYPE_INT, 34),
        ],
        4,
    )
    elem_end(s_uses_sdk, 4)

    elem_start(
        s_uses_perm,
        [(s_ns_uri, str_map["name"], s_perm_net, TYPE_STR, s_perm_net)],
        5,
    )
    elem_end(s_uses_perm, 5)

    elem_start(
        s_uses_perm,
        [(s_ns_uri, str_map["name"], s_perm_state, TYPE_STR, s_perm_state)],
        6,
    )
    elem_end(s_uses_perm, 6)

    elem_start(
        s_app,
        [
            (s_ns_uri, str_map["label"], s_app_name, TYPE_STR, s_app_name),
            (s_ns_uri, str_map["icon"], 0xFFFFFFFF, TYPE_REF, 0x7F010000),
            (s_ns_uri, str_map["allowBackup"], 0xFFFFFFFF, TYPE_BOOL, 0x00000000),
            (s_ns_uri, str_map["usesCleartextTraffic"], 0xFFFFFFFF, TYPE_BOOL, 0x00000000),
        ],
        8,
    )

    elem_start(
        s_activity,
        [
            (s_ns_uri, str_map["theme"], 0xFFFFFFFF, TYPE_REF, 0x0103022F),
            (s_ns_uri, str_map["label"], s_app_name, TYPE_STR, s_app_name),
            (s_ns_uri, str_map["name"], s_act_cls, TYPE_STR, s_act_cls),
            (s_ns_uri, str_map["exported"], 0xFFFFFFFF, TYPE_BOOL, 0xFFFFFFFF),
        ],
        10,
    )

    elem_start(s_intent_filter, [], 14)
    elem_start(
        s_action,
        [(s_ns_uri, str_map["name"], s_act_main, TYPE_STR, s_act_main)],
        15,
    )
    elem_end(s_action, 15)
    elem_start(
        s_category,
        [(s_ns_uri, str_map["name"], s_cat_launcher, TYPE_STR, s_cat_launcher)],
        16,
    )
    elem_end(s_category, 16)
    elem_end(s_intent_filter, 17)

    elem_end(s_activity, 18)
    elem_end(s_app, 19)
    elem_end(s_manifest, 20)
    ns_end(s_ns_prefix, s_ns_uri, 20)

    body = string_pool_chunk + res_map_chunk + b"".join(xml_chunks)
    return struct.pack("<HHI", 0x0003, 8, 8 + len(body)) + body


def mutf8_encode(s: str) -> bytes:
    raw = s.encode("utf-8")
    return uleb128(len(s)) + raw + b"\x00"


class DalvikAssembler:
    """Two-pass tiny Dalvik code-unit assembler with exact label & branch resolution."""

    def __init__(self) -> None:
        self.items: list[tuple[str | None, int, callable]] = []
        self.labels: dict[str, int] = {}

    def label(self, name: str) -> None:
        self.items.append((name, 0, lambda _pc, _labels: b""))

    def emit(self, raw: bytes) -> None:
        assert len(raw) % 2 == 0
        units = len(raw) // 2
        self.items.append((None, units, lambda _pc, _labels, r=raw: r))

    def if_eqz(self, reg: int, target: str) -> None:
        self.items.append(
            (
                None,
                2,
                lambda pc, labels, r=reg, t=target: struct.pack(
                    "<Hh", 0x38 | (r << 8), labels[t] - pc
                ),
            )
        )

    def if_nez(self, reg: int, target: str) -> None:
        self.items.append(
            (
                None,
                2,
                lambda pc, labels, r=reg, t=target: struct.pack(
                    "<Hh", 0x39 | (r << 8), labels[t] - pc
                ),
            )
        )

    def goto16(self, target: str) -> None:
        self.items.append(
            (
                None,
                2,
                lambda pc, labels, t=target: struct.pack("<Hh", 0x0029, labels[t] - pc),
            )
        )

    def fmt_35c(self, opcode: int, regs: list[int], method_id: int) -> None:
        count = len(regs)
        padded = regs + [0] * (5 - count)
        a, c, d, e, f, g = count, padded[0], padded[1], padded[2], padded[3], padded[4]
        w0 = opcode | ((a << 4 | g) << 8)
        w1 = method_id
        w2 = c | (d << 4) | (e << 8) | (f << 12)
        self.emit(struct.pack("<HHH", w0, w1, w2))

    def assemble(self) -> tuple[bytes, dict[str, int]]:
        pc = 0
        labels: dict[str, int] = {}
        for lbl, units, _fn in self.items:
            if lbl is not None:
                labels[lbl] = pc
            pc += units

        pc = 0
        chunks: list[bytes] = []
        for _lbl, units, fn in self.items:
            if units:
                chunks.append(fn(pc, labels))
            pc += units
        return b"".join(chunks), labels


def build_classes_dex() -> bytes:
    """
    Valid DEX 035 defining:
      1. app.mwalimuhub.hub.HubWebViewClient (extends WebViewClient):
         - serves bundled `assets/www/...` locally on `https://app.mwalimuhub.hub/...`
         - falls back cleanly to `assets/www/index.html` for all SPA routes
         - lets external HTTPS requests (Supabase, CDNs) pass straight to network
      2. app.mwalimuhub.hub.MainActivity (extends Activity):
         - configures CookieManager, JS, DOM storage, WebViewClient
         - handles Android Back button (`onBackPressed`) via `webView.goBack()`
         - loads `https://app.mwalimuhub.hub/`
    """
    pkg_slash = APP_PACKAGE.replace(".", "/")
    t_main = f"L{pkg_slash}/MainActivity;"
    t_client = f"L{pkg_slash}/HubWebViewClient;"

    all_strings = {
        "<init>",
        "Landroid/app/Activity;",
        "Landroid/content/Context;",
        "Landroid/content/res/AssetManager;",
        "Landroid/net/Uri;",
        "Landroid/os/Bundle;",
        "Landroid/view/View;",
        "Landroid/webkit/CookieManager;",
        "Landroid/webkit/WebResourceRequest;",
        "Landroid/webkit/WebResourceResponse;",
        "Landroid/webkit/WebSettings;",
        "Landroid/webkit/WebView;",
        "Landroid/webkit/WebViewClient;",
        t_client,
        t_main,
        "Ljava/io/ByteArrayInputStream;",
        "Ljava/io/InputStream;",
        "Ljava/lang/Object;",
        "Ljava/lang/String;",
        "Ljava/lang/StringBuilder;",
        "Ljava/lang/Throwable;",
        "[B",
        "I",
        "L",
        "LI",
        "LL",
        "LLL",
        "V",
        "VL",
        "VLLL",
        "VLZ",
        "VZ",
        "Z",
        "ZL",
        "append",
        "assets",
        "canGoBack",
        "endsWith",
        "equals",
        "getAssets",
        "getBytes",
        "getHost",
        "getInstance",
        "getPath",
        "getSettings",
        "getUrl",
        "goBack",
        "loadUrl",
        "onBackPressed",
        "onCreate",
        "open",
        "resolveMime",
        "setAcceptCookie",
        "setAcceptThirdPartyCookies",
        "setAllowContentAccess",
        "setAllowFileAccess",
        "setContentView",
        "setDomStorageEnabled",
        "setJavaScriptEnabled",
        "setWebViewClient",
        "shouldInterceptRequest",
        "startsWith",
        "substring",
        "toString",
        "webView",
        # Runtime string literals
        APP_HOST,
        APP_ENTRY_URL,
        "/",
        "",
        "index.html",
        "api/",
        "www/",
        "www/index.html",
        "UTF-8",
        '{"offline":true}',
        ".js",
        ".mjs",
        ".css",
        ".html",
        ".json",
        ".webmanifest",
        ".png",
        ".jpg",
        ".jpeg",
        ".svg",
        ".woff2",
        ".woff",
        ".ico",
        "application/javascript",
        "text/css",
        "text/html",
        "application/json",
        "application/manifest+json",
        "image/png",
        "image/jpeg",
        "image/svg+xml",
        "font/woff2",
        "font/woff",
        "image/x-icon",
        "application/octet-stream",
    }
    strings = sorted(all_strings)
    s_idx = {s: i for i, s in enumerate(strings)}

    type_names = [
        "I",
        "Landroid/app/Activity;",
        "Landroid/content/Context;",
        "Landroid/content/res/AssetManager;",
        "Landroid/net/Uri;",
        "Landroid/os/Bundle;",
        "Landroid/view/View;",
        "Landroid/webkit/CookieManager;",
        "Landroid/webkit/WebResourceRequest;",
        "Landroid/webkit/WebResourceResponse;",
        "Landroid/webkit/WebSettings;",
        "Landroid/webkit/WebView;",
        "Landroid/webkit/WebViewClient;",
        t_client,
        t_main,
        "Ljava/io/ByteArrayInputStream;",
        "Ljava/io/InputStream;",
        "Ljava/lang/Object;",
        "Ljava/lang/String;",
        "Ljava/lang/StringBuilder;",
        "Ljava/lang/Throwable;",
        "[B",
        "V",
        "Z",
    ]
    types = sorted(type_names, key=lambda t: s_idx[t])
    t_idx = {t: i for i, t in enumerate(types)}

    # Protos sorted by (ret_t, params)
    proto_defs = [
        ("V", (), "V", t_idx["V"]),
        ("VL", (t_idx["Landroid/content/res/AssetManager;"],), "VL_am", t_idx["V"]),
        ("VL", (t_idx["Landroid/content/Context;"],), "VL_ctx", t_idx["V"]),
        ("VL", (t_idx["Landroid/os/Bundle;"],), "VL_bundle", t_idx["V"]),
        ("VL", (t_idx["Landroid/view/View;"],), "VL_view", t_idx["V"]),
        ("VL", (t_idx["Landroid/webkit/WebViewClient;"],), "VL_wvc", t_idx["V"]),
        ("VL", (t_idx["Ljava/lang/String;"],), "VL_str", t_idx["V"]),
        ("VL", (t_idx["[B"],), "VL_bytes", t_idx["V"]),
        ("VZ", (t_idx["Z"],), "VZ", t_idx["V"]),
        ("VLZ", (t_idx["Landroid/webkit/WebView;"], t_idx["Z"]), "VLZ_wv", t_idx["V"]),
        (
            "VLLL",
            (t_idx["Ljava/lang/String;"], t_idx["Ljava/lang/String;"], t_idx["Ljava/io/InputStream;"]),
            "VLLL_resp",
            t_idx["V"],
        ),
        ("Z", (), "Z", t_idx["Z"]),
        ("ZL", (t_idx["Ljava/lang/Object;"],), "ZL_obj", t_idx["Z"]),
        ("ZL", (t_idx["Ljava/lang/String;"],), "ZL_str", t_idx["Z"]),
        ("L", (), "L_am", t_idx["Landroid/content/res/AssetManager;"]),
        ("L", (), "L_uri", t_idx["Landroid/net/Uri;"]),
        ("L", (), "L_cm", t_idx["Landroid/webkit/CookieManager;"]),
        ("L", (), "L_ws", t_idx["Landroid/webkit/WebSettings;"]),
        ("L", (), "L_str", t_idx["Ljava/lang/String;"]),
        ("L", (), "L_bytes", t_idx["[B"]),
        ("LI", (t_idx["I"],), "LI_str", t_idx["Ljava/lang/String;"]),
        ("LL", (t_idx["Ljava/lang/String;"],), "LL_str_str", t_idx["Ljava/lang/String;"]),
        ("LL", (t_idx["Ljava/lang/String;"],), "LL_str_sb", t_idx["Ljava/lang/StringBuilder;"]),
        ("LL", (t_idx["Ljava/lang/String;"],), "LL_str_is", t_idx["Ljava/io/InputStream;"]),
        (
            "LLL",
            (t_idx["Landroid/webkit/WebView;"], t_idx["Landroid/webkit/WebResourceRequest;"]),
            "LLL_intercept",
            t_idx["Landroid/webkit/WebResourceResponse;"],
        ),
    ]

    proto_specs = [(ret_t, params, s_idx[shorty], tag) for shorty, params, tag, ret_t in proto_defs]
    proto_specs.sort(key=lambda item: (item[0], item[1]))
    p_idx = {tag: i for i, (_, _, _, tag) in enumerate(proto_specs)}

    # Fields sorted by (class_idx, name_idx, type_idx)
    field_defs = [
        (t_idx[t_client], t_idx["Landroid/content/res/AssetManager;"], s_idx["assets"], "client_assets"),
        (t_idx[t_main], t_idx["Landroid/webkit/WebView;"], s_idx["webView"], "main_webView"),
    ]
    field_defs.sort(key=lambda item: (item[0], item[2], item[1]))
    f_idx = {tag: i for i, (_, _, _, tag) in enumerate(field_defs)}

    # Methods sorted by (class_idx, name_idx, proto_idx)
    method_defs = [
        (t_idx[t_client], p_idx["VL_am"], s_idx["<init>"], "client_init"),
        (t_idx[t_client], p_idx["LL_str_str"], s_idx["resolveMime"], "client_resolveMime"),
        (t_idx[t_client], p_idx["LLL_intercept"], s_idx["shouldInterceptRequest"], "client_intercept"),
        (t_idx[t_main], p_idx["V"], s_idx["<init>"], "main_init"),
        (t_idx[t_main], p_idx["V"], s_idx["onBackPressed"], "main_onBack"),
        (t_idx[t_main], p_idx["VL_bundle"], s_idx["onCreate"], "main_onCreate"),
        (t_idx["Landroid/app/Activity;"], p_idx["V"], s_idx["<init>"], "act_init"),
        (t_idx["Landroid/app/Activity;"], p_idx["V"], s_idx["onBackPressed"], "act_onBack"),
        (t_idx["Landroid/app/Activity;"], p_idx["VL_bundle"], s_idx["onCreate"], "act_onCreate"),
        (t_idx["Landroid/app/Activity;"], p_idx["VL_view"], s_idx["setContentView"], "act_setContentView"),
        (t_idx["Landroid/content/Context;"], p_idx["L_am"], s_idx["getAssets"], "ctx_getAssets"),
        (t_idx["Landroid/content/res/AssetManager;"], p_idx["LL_str_is"], s_idx["open"], "am_open"),
        (t_idx["Landroid/net/Uri;"], p_idx["L_str"], s_idx["getHost"], "uri_getHost"),
        (t_idx["Landroid/net/Uri;"], p_idx["L_str"], s_idx["getPath"], "uri_getPath"),
        (t_idx["Landroid/webkit/CookieManager;"], p_idx["L_cm"], s_idx["getInstance"], "cm_getInstance"),
        (t_idx["Landroid/webkit/CookieManager;"], p_idx["VZ"], s_idx["setAcceptCookie"], "cm_setAcceptCookie"),
        (t_idx["Landroid/webkit/CookieManager;"], p_idx["VLZ_wv"], s_idx["setAcceptThirdPartyCookies"], "cm_setThirdParty"),
        (t_idx["Landroid/webkit/WebResourceRequest;"], p_idx["L_uri"], s_idx["getUrl"], "req_getUrl"),
        (t_idx["Landroid/webkit/WebResourceResponse;"], p_idx["VLLL_resp"], s_idx["<init>"], "resp_init"),
        (t_idx["Landroid/webkit/WebSettings;"], p_idx["VZ"], s_idx["setAllowContentAccess"], "ws_setContent"),
        (t_idx["Landroid/webkit/WebSettings;"], p_idx["VZ"], s_idx["setAllowFileAccess"], "ws_setFile"),
        (t_idx["Landroid/webkit/WebSettings;"], p_idx["VZ"], s_idx["setDomStorageEnabled"], "ws_setDom"),
        (t_idx["Landroid/webkit/WebSettings;"], p_idx["VZ"], s_idx["setJavaScriptEnabled"], "ws_setJs"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["VL_ctx"], s_idx["<init>"], "wv_init"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["Z"], s_idx["canGoBack"], "wv_canGoBack"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["L_ws"], s_idx["getSettings"], "wv_getSettings"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["V"], s_idx["goBack"], "wv_goBack"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["VL_str"], s_idx["loadUrl"], "wv_loadUrl"),
        (t_idx["Landroid/webkit/WebView;"], p_idx["VL_wvc"], s_idx["setWebViewClient"], "wv_setClient"),
        (t_idx["Landroid/webkit/WebViewClient;"], p_idx["V"], s_idx["<init>"], "wvc_init"),
        (t_idx["Ljava/io/ByteArrayInputStream;"], p_idx["VL_bytes"], s_idx["<init>"], "bais_init"),
        (t_idx["Ljava/lang/String;"], p_idx["ZL_str"], s_idx["endsWith"], "str_endsWith"),
        (t_idx["Ljava/lang/String;"], p_idx["ZL_obj"], s_idx["equals"], "str_equals"),
        (t_idx["Ljava/lang/String;"], p_idx["L_bytes"], s_idx["getBytes"], "str_getBytes"),
        (t_idx["Ljava/lang/String;"], p_idx["ZL_str"], s_idx["startsWith"], "str_startsWith"),
        (t_idx["Ljava/lang/String;"], p_idx["LI_str"], s_idx["substring"], "str_substring"),
        (t_idx["Ljava/lang/StringBuilder;"], p_idx["VL_str"], s_idx["<init>"], "sb_init"),
        (t_idx["Ljava/lang/StringBuilder;"], p_idx["LL_str_sb"], s_idx["append"], "sb_append"),
        (t_idx["Ljava/lang/StringBuilder;"], p_idx["L_str"], s_idx["toString"], "sb_toString"),
    ]
    method_defs.sort(key=lambda item: (item[0], item[2], item[1]))
    m_idx = {tag: i for i, (_, _, _, tag) in enumerate(method_defs)}

    def const_string(reg: int, s: str) -> bytes:
        idx = s_idx[s]
        if idx < 0x10000:
            return struct.pack("<HH", 0x1A | (reg << 8), idx)
        return struct.pack("<HI", 0x1B | (reg << 8), idx)

    def new_instance(reg: int, t: str) -> bytes:
        return struct.pack("<HH", 0x22 | (reg << 8), t_idx[t])

    def move_res_obj(reg: int) -> bytes:
        return struct.pack("<H", 0x0C | (reg << 8))

    def move_res(reg: int) -> bytes:
        return struct.pack("<H", 0x0A | (reg << 8))

    def const_4(reg: int, val: int) -> bytes:
        return struct.pack("<H", 0x12 | ((reg | ((val & 0xF) << 4)) << 8))

    def ret_void() -> bytes:
        return struct.pack("<H", 0x000E)

    def ret_obj(reg: int) -> bytes:
        return struct.pack("<H", 0x11 | (reg << 8))

    def iget_obj(dst: int, obj: int, field_tag: str) -> bytes:
        return struct.pack("<HH", 0x54 | ((dst | (obj << 4)) << 8), f_idx[field_tag])

    def iput_obj(src: int, obj: int, field_tag: str) -> bytes:
        return struct.pack("<HH", 0x5B | ((src | (obj << 4)) << 8), f_idx[field_tag])

    def make_code_item(
        regs: int,
        ins: int,
        outs: int,
        insns: bytes,
        tries: list[tuple[int, int, int, int]] | None = None,
    ) -> bytes:
        tries_list = tries or []
        hdr = struct.pack(
            "<HHHHII", regs, ins, outs, len(tries_list), 0, len(insns) // 2
        )
        blob = bytearray(hdr + insns)
        if tries_list:
            if (len(insns) // 2) % 2 == 1:
                blob.extend(b"\x00\x00")
            # Build encoded_catch_handler_list
            handler_list = bytearray(uleb128(len(tries_list)))
            for start_u, count_u, catch_type_idx, handler_u in tries_list:
                handler_off = len(handler_list)
                blob.extend(struct.pack("<IHH", start_u, count_u, handler_off))
                handler_list.extend(sleb128(1))
                handler_list.extend(uleb128(catch_type_idx))
                handler_list.extend(uleb128(handler_u))
            blob.extend(handler_list)
        while len(blob) % 4 != 0:
            blob.append(0)
        return bytes(blob)

    # ---- 1. HubWebViewClient.<init>(AssetManager) ----
    asm = DalvikAssembler()
    asm.fmt_35c(0x70, [0], m_idx["wvc_init"])  # super.<init>()
    asm.emit(iput_obj(1, 0, "client_assets"))
    asm.emit(ret_void())
    insns_c_init, _ = asm.assemble()
    code_c_init = make_code_item(2, 2, 1, insns_c_init)

    # ---- 2. HubWebViewClient.resolveMime(String) -> String ----
    asm = DalvikAssembler()
    # v2 = path
    ext_map = [
        (".js", "application/javascript"),
        (".mjs", "application/javascript"),
        (".css", "text/css"),
        (".html", "text/html"),
        (".json", "application/json"),
        (".webmanifest", "application/manifest+json"),
        (".png", "image/png"),
        (".jpg", "image/jpeg"),
        (".jpeg", "image/jpeg"),
        (".svg", "image/svg+xml"),
        (".woff2", "font/woff2"),
        (".woff", "font/woff"),
        (".ico", "image/x-icon"),
    ]
    for i, (suffix, mime) in enumerate(ext_map):
        nxt = f"next_{i}"
        asm.emit(const_string(1, suffix))
        asm.fmt_35c(0x6E, [2, 1], m_idx["str_endsWith"])
        asm.emit(move_res(0))
        asm.if_eqz(0, nxt)
        asm.emit(const_string(0, mime))
        asm.emit(ret_obj(0))
        asm.label(nxt)
    asm.emit(const_string(0, "application/octet-stream"))
    asm.emit(ret_obj(0))
    insns_c_mime, _ = asm.assemble()
    code_c_mime = make_code_item(3, 1, 2, insns_c_mime)

    # ---- 3. HubWebViewClient.shouldInterceptRequest(WebView, WebResourceRequest) ----
    # registers=7 (v0..v3 scratch, v4=this, v5=view, v6=req), ins=3, outs=4
    asm = DalvikAssembler()
    asm.fmt_35c(0x72, [6], m_idx["req_getUrl"])  # invoke-interface req.getUrl()
    asm.emit(move_res_obj(0))  # v0 = uri
    asm.fmt_35c(0x6E, [0], m_idx["uri_getHost"])
    asm.emit(move_res_obj(1))  # v1 = host
    asm.emit(const_string(2, APP_HOST))
    asm.fmt_35c(0x6E, [2, 1], m_idx["str_equals"])
    asm.emit(move_res(1))
    asm.if_nez(1, "host_ok")
    asm.emit(const_4(0, 0))
    asm.emit(ret_obj(0))

    asm.label("host_ok")
    asm.fmt_35c(0x6E, [0], m_idx["uri_getPath"])
    asm.emit(move_res_obj(0))  # v0 = path
    asm.if_nez(0, "path_nonnull")
    asm.emit(const_string(0, "index.html"))
    asm.goto16("path_ready")

    asm.label("path_nonnull")
    asm.emit(const_string(1, "/"))
    asm.fmt_35c(0x6E, [0, 1], m_idx["str_startsWith"])
    asm.emit(move_res(1))
    asm.if_eqz(1, "check_empty")
    asm.emit(const_4(1, 1))
    asm.fmt_35c(0x6E, [0, 1], m_idx["str_substring"])
    asm.emit(move_res_obj(0))

    asm.label("check_empty")
    asm.emit(const_string(1, ""))
    asm.fmt_35c(0x6E, [0, 1], m_idx["str_equals"])
    asm.emit(move_res(1))
    asm.if_eqz(1, "path_ready")
    asm.emit(const_string(0, "index.html"))

    asm.label("path_ready")
    # If path starts with "api/", return offline JSON cleanly
    asm.emit(const_string(1, "api/"))
    asm.fmt_35c(0x6E, [0, 1], m_idx["str_startsWith"])
    asm.emit(move_res(1))
    asm.if_eqz(1, "try_asset")
    asm.emit(new_instance(0, "Ljava/io/ByteArrayInputStream;"))
    asm.emit(const_string(1, '{"offline":true}'))
    asm.fmt_35c(0x6E, [1], m_idx["str_getBytes"])
    asm.emit(move_res_obj(1))
    asm.fmt_35c(0x70, [0, 1], m_idx["bais_init"])
    asm.emit(new_instance(1, "Landroid/webkit/WebResourceResponse;"))
    asm.emit(const_string(2, "application/json"))
    asm.emit(const_string(3, "UTF-8"))
    asm.fmt_35c(0x70, [1, 2, 3, 0], m_idx["resp_init"])
    asm.emit(ret_obj(1))

    asm.label("try_asset")
    # Build "www/" + path -> v1, then open via this.assets -> v2
    asm.emit(new_instance(1, "Ljava/lang/StringBuilder;"))
    asm.emit(const_string(2, "www/"))
    asm.fmt_35c(0x70, [1, 2], m_idx["sb_init"])
    asm.fmt_35c(0x6E, [1, 0], m_idx["sb_append"])
    asm.emit(move_res_obj(1))
    asm.fmt_35c(0x6E, [1], m_idx["sb_toString"])
    asm.emit(move_res_obj(1))  # v1 = "www/" + path
    asm.emit(iget_obj(2, 4, "client_assets"))  # v2 = this.assets
    asm.fmt_35c(0x6E, [2, 1], m_idx["am_open"])
    asm.emit(move_res_obj(2))  # v2 = InputStream
    asm.label("try_asset_end")
    asm.goto16("have_stream")

    asm.label("catch_asset")
    asm.emit(const_string(0, "index.html"))
    asm.emit(iget_obj(2, 4, "client_assets"))
    asm.emit(const_string(1, "www/index.html"))
    asm.fmt_35c(0x6E, [2, 1], m_idx["am_open"])
    asm.emit(move_res_obj(2))

    asm.label("have_stream")
    asm.fmt_35c(0x71, [0], m_idx["client_resolveMime"])
    asm.emit(move_res_obj(1))  # v1 = mimeType
    asm.emit(new_instance(0, "Landroid/webkit/WebResourceResponse;"))
    asm.emit(const_string(3, "UTF-8"))
    asm.fmt_35c(0x70, [0, 1, 3, 2], m_idx["resp_init"])
    asm.emit(ret_obj(0))

    insns_c_intercept, lbl_c_intercept = asm.assemble()
    code_c_intercept = make_code_item(
        7,
        3,
        4,
        insns_c_intercept,
        tries=[
            (
                lbl_c_intercept["try_asset"],
                lbl_c_intercept["try_asset_end"] - lbl_c_intercept["try_asset"],
                t_idx["Ljava/lang/Throwable;"],
                lbl_c_intercept["catch_asset"],
            )
        ],
    )

    # ---- 4. MainActivity.<init>() ----
    asm = DalvikAssembler()
    asm.fmt_35c(0x70, [0], m_idx["act_init"])
    asm.emit(ret_void())
    insns_m_init, _ = asm.assemble()
    code_m_init = make_code_item(1, 1, 1, insns_m_init)

    # ---- 5. MainActivity.onBackPressed() ----
    # registers=2 (v0=webView, v1=this), ins=1, outs=1
    asm = DalvikAssembler()
    asm.emit(iget_obj(0, 1, "main_webView"))
    asm.if_eqz(0, "super_back")
    asm.fmt_35c(0x6E, [0], m_idx["wv_canGoBack"])
    asm.emit(move_res(0))
    asm.if_eqz(0, "super_back")
    asm.emit(iget_obj(0, 1, "main_webView"))
    asm.fmt_35c(0x6E, [0], m_idx["wv_goBack"])
    asm.emit(ret_void())
    asm.label("super_back")
    asm.fmt_35c(0x6F, [1], m_idx["act_onBack"])
    asm.emit(ret_void())
    insns_m_back, _ = asm.assemble()
    code_m_back = make_code_item(2, 1, 1, insns_m_back)

    # ---- 6. MainActivity.onCreate(Bundle) ----
    # registers=5 (v0, v1, v2, v3=this, v4=savedInstanceState), ins=2, outs=3
    asm = DalvikAssembler()
    asm.fmt_35c(0x6F, [3, 4], m_idx["act_onCreate"])  # super.onCreate(b)
    asm.emit(new_instance(0, "Landroid/webkit/WebView;"))
    asm.fmt_35c(0x70, [0, 3], m_idx["wv_init"])  # v0 = new WebView(this)
    asm.emit(iput_obj(0, 3, "main_webView"))  # this.webView = v0
    asm.fmt_35c(0x71, [], m_idx["cm_getInstance"])
    asm.emit(move_res_obj(1))  # v1 = CookieManager
    asm.emit(const_4(2, 1))
    asm.fmt_35c(0x6E, [1, 2], m_idx["cm_setAcceptCookie"])
    asm.fmt_35c(0x6E, [1, 0, 2], m_idx["cm_setThirdParty"])
    asm.fmt_35c(0x6E, [0], m_idx["wv_getSettings"])
    asm.emit(move_res_obj(1))  # v1 = WebSettings
    asm.fmt_35c(0x6E, [1, 2], m_idx["ws_setJs"])
    asm.fmt_35c(0x6E, [1, 2], m_idx["ws_setDom"])
    asm.fmt_35c(0x6E, [1, 2], m_idx["ws_setContent"])
    asm.emit(const_4(2, 0))
    asm.fmt_35c(0x6E, [1, 2], m_idx["ws_setFile"])
    asm.emit(new_instance(1, t_client))
    asm.fmt_35c(0x6E, [3], m_idx["ctx_getAssets"])
    asm.emit(move_res_obj(2))  # v2 = AssetManager
    asm.fmt_35c(0x70, [1, 2], m_idx["client_init"])  # new HubWebViewClient(assets)
    asm.fmt_35c(0x6E, [0, 1], m_idx["wv_setClient"])
    asm.fmt_35c(0x6E, [3, 0], m_idx["act_setContentView"])
    asm.emit(const_string(1, APP_ENTRY_URL))
    asm.fmt_35c(0x6E, [0, 1], m_idx["wv_loadUrl"])
    asm.emit(ret_void())
    insns_m_create, _ = asm.assemble()
    code_m_create = make_code_item(5, 2, 3, insns_m_create)

    # Assemble DEX file layout
    header_size = 0x70
    string_ids_off = header_size
    type_ids_off = string_ids_off + 4 * len(strings)
    proto_ids_off = type_ids_off + 4 * len(types)
    field_ids_off = proto_ids_off + 12 * len(proto_specs)
    method_ids_off = field_ids_off + 8 * len(field_defs)
    class_defs_off = method_ids_off + 8 * len(method_defs)
    data_off = class_defs_off + 32 * 2

    buf = bytearray(data_off)

    def align4() -> None:
        while len(buf) % 4 != 0:
            buf.append(0)

    # 1. type_lists
    type_list_offsets: dict[str, int] = {}
    type_list_count = 0
    for _, params, _, tag in proto_specs:
        if params:
            align4()
            type_list_offsets[tag] = len(buf)
            buf.extend(struct.pack(f"<I{len(params)}H", len(params), *params))
            type_list_count += 1
        else:
            type_list_offsets[tag] = 0

    # 2. string_data_items
    string_data_offsets: list[int] = []
    for s in strings:
        string_data_offsets.append(len(buf))
        buf.extend(mutf8_encode(s))

    # 3. code_items (4-byte aligned)
    code_blobs = [
        ("c_init", code_c_init),
        ("c_mime", code_c_mime),
        ("c_intercept", code_c_intercept),
        ("m_init", code_m_init),
        ("m_back", code_m_back),
        ("m_create", code_m_create),
    ]
    code_offsets: dict[str, int] = {}
    for cname, cblob in code_blobs:
        align4()
        code_offsets[cname] = len(buf)
        buf.extend(cblob)

    # 4. class_data_items
    # Helper to encode differential ULEB128 lists
    def encode_class_data(
        inst_fields: list[tuple[int, int]],
        direct_methods: list[tuple[int, int, int]],
        virtual_methods: list[tuple[int, int, int]],
    ) -> bytes:
        out = bytearray()
        out.extend(uleb128(0))  # static_fields
        out.extend(uleb128(len(inst_fields)))
        out.extend(uleb128(len(direct_methods)))
        out.extend(uleb128(len(virtual_methods)))
        prev = 0
        for fid, acc in sorted(inst_fields, key=lambda x: x[0]):
            out.extend(uleb128(fid - prev))
            out.extend(uleb128(acc))
            prev = fid
        prev = 0
        for mid, acc, coff in sorted(direct_methods, key=lambda x: x[0]):
            out.extend(uleb128(mid - prev))
            out.extend(uleb128(acc))
            out.extend(uleb128(coff))
            prev = mid
        prev = 0
        for mid, acc, coff in sorted(virtual_methods, key=lambda x: x[0]):
            out.extend(uleb128(mid - prev))
            out.extend(uleb128(acc))
            out.extend(uleb128(coff))
            prev = mid
        return bytes(out)

    client_class_data_off = len(buf)
    buf.extend(
        encode_class_data(
            inst_fields=[(f_idx["client_assets"], 0x0012)],
            direct_methods=[
                (m_idx["client_init"], 0x10001, code_offsets["c_init"]),
                (m_idx["client_resolveMime"], 0x000A, code_offsets["c_mime"]),
            ],
            virtual_methods=[
                (m_idx["client_intercept"], 0x0001, code_offsets["c_intercept"]),
            ],
        )
    )

    main_class_data_off = len(buf)
    buf.extend(
        encode_class_data(
            inst_fields=[(f_idx["main_webView"], 0x0002)],
            direct_methods=[
                (m_idx["main_init"], 0x10001, code_offsets["m_init"]),
            ],
            virtual_methods=[
                (m_idx["main_onBack"], 0x0001, code_offsets["m_back"]),
                (m_idx["main_onCreate"], 0x0004, code_offsets["m_create"]),
            ],
        )
    )

    # 5. map_list (4-byte aligned)
    align4()
    map_off = len(buf)
    first_type_list_off = min(v for v in type_list_offsets.values() if v)
    map_items = [
        (0x0000, 1, 0),
        (0x0001, len(strings), string_ids_off),
        (0x0002, len(types), type_ids_off),
        (0x0003, len(proto_specs), proto_ids_off),
        (0x0004, len(field_defs), field_ids_off),
        (0x0005, len(method_defs), method_ids_off),
        (0x0006, 2, class_defs_off),
        (0x1001, type_list_count, first_type_list_off),
        (0x2002, len(strings), string_data_offsets[0]),
        (0x2001, len(code_blobs), code_offsets["c_init"]),
        (0x2000, 2, client_class_data_off),
        (0x1000, 1, map_off),
    ]
    buf.extend(struct.pack("<I", len(map_items)))
    for m_type, m_size, m_off in map_items:
        buf.extend(struct.pack("<HHII", m_type, 0, m_size, m_off))

    file_size = len(buf)

    struct.pack_into(f"<{len(strings)}I", buf, string_ids_off, *string_data_offsets)
    struct.pack_into(f"<{len(types)}I", buf, type_ids_off, *[s_idx[t] for t in types])

    p_cursor = proto_ids_off
    for ret_t, _, shorty_s, tag in proto_specs:
        struct.pack_into("<III", buf, p_cursor, shorty_s, ret_t, type_list_offsets[tag])
        p_cursor += 12

    f_cursor = field_ids_off
    for c_t, ft_i, n_s, _ in field_defs:
        struct.pack_into("<HHI", buf, f_cursor, c_t, ft_i, n_s)
        f_cursor += 8

    m_cursor = method_ids_off
    for c_t, p_i, n_s, _ in method_defs:
        struct.pack_into("<HHI", buf, m_cursor, c_t, p_i, n_s)
        m_cursor += 8

    struct.pack_into(
        "<IIIIIIII",
        buf,
        class_defs_off,
        t_idx[t_client],
        0x0001,
        t_idx["Landroid/webkit/WebViewClient;"],
        0,
        0xFFFFFFFF,
        0,
        client_class_data_off,
        0,
    )
    struct.pack_into(
        "<IIIIIIII",
        buf,
        class_defs_off + 32,
        t_idx[t_main],
        0x0001,
        t_idx["Landroid/app/Activity;"],
        0,
        0xFFFFFFFF,
        0,
        main_class_data_off,
        0,
    )

    struct.pack_into(
        "<8sI20sIIIIIIIIIIIIIIIIIIII",
        buf,
        0,
        b"dex\n035\x00",
        0,
        b"\x00" * 20,
        file_size,
        header_size,
        0x12345678,
        0,
        0,
        map_off,
        len(strings),
        string_ids_off,
        len(types),
        type_ids_off,
        len(proto_specs),
        proto_ids_off,
        len(field_defs),
        field_ids_off,
        len(method_defs),
        method_ids_off,
        2,
        class_defs_off,
        file_size - data_off,
        data_off,
    )

    buf[12:32] = hashlib.sha1(buf[32:]).digest()
    struct.pack_into("<I", buf, 8, zlib.adler32(buf[12:]) & 0xFFFFFFFF)
    return bytes(buf)


def collect_bundled_web_assets() -> list[tuple[str, bytes, int]]:
    dist_dir = ROOT / "dist"
    if not (dist_dir / "index.html").exists():
        raise FileNotFoundError(
            "dist/index.html not found — run 'npm run build' before building the APK."
        )

    bundled: list[tuple[str, bytes, int]] = []
    for file_path in sorted(dist_dir.rglob("*")):
        if not file_path.is_file():
            continue
        rel = file_path.relative_to(dist_dir).as_posix()
        # Exclude chat screenshot attachments, APKs, and browser service worker scripts
        if (
            rel.startswith("assets/aistudio/")
            or rel.endswith(".apk")
            or rel == "sw.js"
            or rel.startswith("workbox-")
            or rel == "version.json"
        ):
            continue
        bundled.append((f"assets/www/{rel}", file_path.read_bytes(), zipfile.ZIP_DEFLATED))
    return bundled


def build_zipaligned_unsigned_apk(
    out_path: Path,
    entries: list[tuple[str, bytes, int]],
    meta_entries: list[tuple[str, bytes]],
) -> None:
    with zipfile.ZipFile(out_path, "w") as zf:
        for name, data, comp in entries:
            info = zipfile.ZipInfo(name, date_time=(2026, 12, 16, 0, 0, 0))
            info.compress_type = comp
            if comp == zipfile.ZIP_STORED:
                current_pos = zf.fp.tell() if zf.fp else 0
                base_data_pos = current_pos + 30 + len(name.encode("utf-8"))
                pad_len = (4 - (base_data_pos % 4)) % 4
                if pad_len:
                    info.extra = b"\x00" * pad_len
            zf.writestr(info, data)
        for mf_name, mf_data in meta_entries:
            info = zipfile.ZipInfo(mf_name, date_time=(2026, 12, 16, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, mf_data)


def append_apk_v2_signature(
    unsigned_apk: bytes, key_pem: Path, cert_der: bytes, pub_der: bytes
) -> bytes:
    eocd_idx = unsigned_apk.rfind(b"\x50\x4b\x05\x06")
    if eocd_idx == -1:
        raise ValueError("Missing EOCD record in APK")

    cd_size, cd_offset = struct.unpack_from("<II", unsigned_apk, eocd_idx + 12)
    sec1 = unsigned_apk[:cd_offset]
    sec3 = unsigned_apk[cd_offset : cd_offset + cd_size]
    sec4 = bytearray(unsigned_apk[eocd_idx:])
    struct.pack_into("<I", sec4, 16, cd_offset)

    def chunk_digests(data: bytes) -> list[bytes]:
        chunk_size = 1024 * 1024
        if not data:
            return [hashlib.sha256(b"\xa5" + struct.pack("<I", 0)).digest()]
        out = []
        for i in range(0, len(data), chunk_size):
            piece = data[i : i + chunk_size]
            out.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(piece)) + piece).digest())
        return out

    all_chunks = chunk_digests(sec1) + chunk_digests(sec3) + chunk_digests(bytes(sec4))
    top_digest = hashlib.sha256(
        b"\x5a" + struct.pack("<I", len(all_chunks)) + b"".join(all_chunks)
    ).digest()

    def lp(payload: bytes) -> bytes:
        return struct.pack("<I", len(payload)) + payload

    sig_alg_rsa_sha256 = 0x0103
    digests_seq = lp(struct.pack("<I", sig_alg_rsa_sha256) + lp(top_digest))
    certs_seq = lp(cert_der)
    attrs_seq = b""
    signed_data = lp(digests_seq) + lp(certs_seq) + lp(attrs_seq)

    with tempfile.NamedTemporaryFile() as tmp:
        tmp.write(signed_data)
        tmp.flush()
        raw_sig = subprocess.check_output(
            ["openssl", "dgst", "-sha256", "-sign", str(key_pem), tmp.name]
        )

    signatures_seq = lp(struct.pack("<I", sig_alg_rsa_sha256) + lp(raw_sig))
    signer = lp(signed_data) + lp(signatures_seq) + lp(pub_der)
    v2_value = lp(lp(signer))

    pair = struct.pack("<QI", 4 + len(v2_value), 0x7109871A) + v2_value
    base_inner_len = len(pair) + 8 + 16
    pad_pair = b""
    rem = (8 + base_inner_len) % 4096
    if rem != 0:
        pad_needed = 4096 - rem
        if pad_needed >= 12:
            pad_val_len = pad_needed - 12
            pad_pair = struct.pack("<QI", 4 + pad_val_len, 0x42726577) + (b"\x00" * pad_val_len)

    inner = pair + pad_pair
    size_of_block = len(inner) + 8 + 16
    sig_block = (
        struct.pack("<Q", size_of_block)
        + inner
        + struct.pack("<Q", size_of_block)
        + b"APK Sig Block 42"
    )

    new_cd_offset = cd_offset + len(sig_block)
    final_eocd = bytearray(unsigned_apk[eocd_idx:])
    struct.pack_into("<I", final_eocd, 16, new_cd_offset)

    return sec1 + sig_block + sec3 + bytes(final_eocd)


def verify_apk_self_check(apk_bytes: bytes) -> None:
    magic_idx = apk_bytes.rfind(b"APK Sig Block 42")
    assert magic_idx != -1, "Missing APK Sig Block 42"
    eocd_idx = apk_bytes.rfind(b"\x50\x4b\x05\x06")
    assert eocd_idx != -1, "Missing EOCD"
    _cd_size, cd_offset = struct.unpack_from("<II", apk_bytes, eocd_idx + 12)
    assert cd_offset == magic_idx + 16, f"CD offset {cd_offset} != sig block end {magic_idx + 16}"
    block_size_footer = struct.unpack_from("<Q", apk_bytes, magic_idx - 8)[0]
    block_start = magic_idx + 16 - 8 - block_size_footer
    block_size_header = struct.unpack_from("<Q", apk_bytes, block_start)[0]
    assert block_size_header == block_size_footer, "APK Sig Block header/footer size mismatch"

    with tempfile.NamedTemporaryFile(suffix=".apk") as tf:
        tf.write(apk_bytes)
        tf.flush()
        with zipfile.ZipFile(tf.name, "r") as zf:
            names = set(zf.namelist())
            assert "assets/www/index.html" in names, "Missing bundled assets/www/index.html in APK"
            for info in zf.infolist():
                if info.compress_type == zipfile.ZIP_STORED:
                    hdr_off = info.header_offset
                    nlen, xlen = struct.unpack_from("<HH", apk_bytes, hdr_off + 26)
                    data_off = hdr_off + 30 + nlen + xlen
                    assert data_off % 4 == 0, f"Stored entry {info.filename} unaligned ({data_off})"


def main() -> None:
    manifest_bytes = build_android_manifest_axml()
    arsc_bytes = build_resources_arsc()
    dex_bytes = build_classes_dex()
    web_assets = collect_bundled_web_assets()

    icon_src = ROOT / "public" / "icon-192.png"
    icon_bytes = icon_src.read_bytes()

    entries: list[tuple[str, bytes, int]] = [
        ("resources.arsc", arsc_bytes, zipfile.ZIP_STORED),
        ("AndroidManifest.xml", manifest_bytes, zipfile.ZIP_DEFLATED),
        ("classes.dex", dex_bytes, zipfile.ZIP_DEFLATED),
        ("res/mipmap-xxhdpi-v4/ic_launcher.png", icon_bytes, zipfile.ZIP_STORED),
        *web_assets,
    ]

    with tempfile.TemporaryDirectory() as tmpdir:
        tdir = Path(tmpdir)
        key_pem = tdir / "key.pem"
        cert_pem = tdir / "cert.pem"
        cert_der_path = tdir / "cert.der"
        pub_der_path = tdir / "pub.der"
        sf_path = tdir / "CERT.SF"
        rsa_path = tdir / "CERT.RSA"

        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-keyout",
                str(key_pem),
                "-out",
                str(cert_pem),
                "-days",
                "10000",
                "-nodes",
                "-subj",
                "/CN=Mwalimu Hub/O=Mwalimu Hub/L=Nairobi/C=KE",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            ["openssl", "x509", "-in", str(cert_pem), "-outform", "DER", "-out", str(cert_der_path)],
            check=True,
        )
        pub_pem_bytes = subprocess.check_output(
            ["openssl", "x509", "-in", str(cert_pem), "-pubkey", "-noout"]
        )
        pub_pem_path = tdir / "pub.pem"
        pub_pem_path.write_bytes(pub_pem_bytes)
        subprocess.run(
            ["openssl", "rsa", "-pubin", "-in", str(pub_pem_path), "-outform", "DER", "-out", str(pub_der_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        def b64sha256(data: bytes) -> str:
            return base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")

        mf_lines = ["Manifest-Version: 1.0", "Created-By: Mwalimu Hub Builder 1.0", ""]
        sf_sections: list[str] = []
        for name, data, _ in entries:
            digest = b64sha256(data)
            section = f"Name: {name}\r\nSHA-256-Digest: {digest}\r\n\r\n"
            mf_lines.append(f"Name: {name}")
            mf_lines.append(f"SHA-256-Digest: {digest}")
            mf_lines.append("")
            sf_sections.append(
                f"Name: {name}\r\nSHA-256-Digest: {b64sha256(section.encode('utf-8'))}\r\n\r\n"
            )

        manifest_mf = "\r\n".join(mf_lines).encode("utf-8")
        cert_sf = (
            "Signature-Version: 1.0\r\n"
            "X-Android-APK-Signed: 2\r\n"
            f"SHA-256-Digest-Manifest: {b64sha256(manifest_mf)}\r\n"
            "Created-By: Mwalimu Hub Builder 1.0\r\n\r\n"
            + "".join(sf_sections)
        ).encode("utf-8")
        sf_path.write_bytes(cert_sf)

        subprocess.run(
            [
                "openssl",
                "cms",
                "-sign",
                "-in",
                str(sf_path),
                "-signer",
                str(cert_pem),
                "-inkey",
                str(key_pem),
                "-outform",
                "DER",
                "-md",
                "sha256",
                "-nosmimecap",
                "-noattr",
                "-binary",
                "-out",
                str(rsa_path),
            ],
            check=True,
        )
        cert_rsa = rsa_path.read_bytes()

        unsigned_apk_path = tdir / "unsigned.apk"
        build_zipaligned_unsigned_apk(
            unsigned_apk_path,
            entries,
            [
                ("META-INF/MANIFEST.MF", manifest_mf),
                ("META-INF/CERT.SF", cert_sf),
                ("META-INF/CERT.RSA", cert_rsa),
            ],
        )

        signed_apk = append_apk_v2_signature(
            unsigned_apk_path.read_bytes(),
            key_pem,
            cert_der_path.read_bytes(),
            pub_der_path.read_bytes(),
        )

    verify_apk_self_check(signed_apk)

    out_public = ROOT / "public" / "mwalimu-hub.apk"
    out_data = ROOT / ".data" / "mwalimu-hub.apk"
    out_dist = ROOT / "dist" / "mwalimu-hub.apk"
    out_data.parent.mkdir(parents=True, exist_ok=True)
    out_public.write_bytes(signed_apk)
    shutil.copy2(out_public, out_data)
    if (ROOT / "dist").exists():
        shutil.copy2(out_public, out_dist)
    print(
        f"Built self-contained APK ({len(signed_apk)} bytes, {len(web_assets)} bundled web assets) -> {out_public}"
    )


if __name__ == "__main__":
    main()
