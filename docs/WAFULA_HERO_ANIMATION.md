# Wafula Hero Welcome Tile Animation

The home dashboard welcome tile (`src/components/ui/TopHero.tsx`) renders a live, muted, seamless-looping video background via `src/components/ui/WafulaHeroAnimation.tsx`.

## Active Assets (`/public/media/`)

| File | Format | Resolution | Duration | Notes |
| --- | --- | --- | --- | --- |
| `wafula-hero-loop.webm` | VP9 (muted) | 960×536, 24 fps | 11.084 s | Primary source for Chromium, Android Chrome, and Firefox |
| `wafula-hero-loop.mp4` | H.264 `yuv420p` (`+faststart`, muted) | 960×536, 24 fps | 11.084 s | Safari / iOS and fallback MP4 source |
| `wafula-hero-poster.jpg` | JPEG | 960×536 | Static | Immediate zero-flash backdrop, reduced-motion fallback, and autoplay-blocked fallback |

Caching headers are configured in `public/_headers` (`/media/*` → `Cache-Control: public, max-age=604800`), so browsers reuse the cached animation across reloads without re-downloading. Video files are intentionally excluded from the Workbox precache pattern in `vite.config.ts`.

## How Playback & Accessibility Work

- **Inline muted autoplay**: `<video autoPlay muted loop playsInline disablePictureInPicture disableRemotePlayback>` plays automatically with no visible controls on desktop, tablet, and mobile browsers.
- **Zero black frames**: The static poster `<img>` stays mounted behind the video and cross-fades in once `onCanPlay` / `onPlaying` fires.
- **Reduced motion**: Respects `prefers-reduced-motion: reduce` (including live OS toggles) by displaying only the static poster frame.
- **Autoplay / network fallback**: If `video.play()` is rejected (e.g., strict battery saver) or the media errors, the tile seamlessly stays on the poster image (and falls back to the bundled `MASCOT_ASSETS.heroBanner` if needed).
- **Context-aware moments (without restarting playback)**:
  - `mood`: `morning` | `afternoon` | `evening` (soft time-of-day sunlight warmth tint).
  - `moment`: `idle` | `celebrating` | `notification` | `loading` (subtle peripheral aura; never reloads or restarts the video stream).

## Upgrading to a Full 3D Rig / Image-to-Video Render

The current loop is generated from pixel-locked keyframes of `src/assets/images/mascot_hero_banner_1797682489569.jpg` encoded with FFmpeg. To swap in a full 60 fps 3D animated render (e.g., Veo, Runway Gen-4, Kling, or Blender), replace the three files in `public/media/` using the same filenames — no code changes are required.

### Source Frame

- Upload `src/assets/images/mascot_hero_banner_1797682489569.jpg` as both the **start frame** and **end frame** so the generated video loops seamlessly.

### Recommended Image-to-Video Prompt

> Keep the exact 3D Pixar-style blue bird mascot wearing a brown leather aviator cap with goggles, yellow knit scarf, and tan backpack standing on the mossy rock beside wildflowers and the domed schoolhouse. Static locked-off camera, bright airy pastel-blue sky on the left half kept clean and uncluttered for UI text readability. Smooth, charming, gentle idle loop: the bird blinks naturally every 3 seconds, subtly bounces on its feet, gently tilts its head toward the left side of the frame, lifts one wing in a friendly warm greeting wave, and gives a brief cheerful smile before relaxing back to its starting pose. The ends of the yellow scarf flutter softly in a light morning breeze. Wildflowers, grass blades, and nearby leaves sway gently. Fluffy white clouds drift slowly across the background sky. Warm, welcoming daylight school atmosphere, crisp 3D shading, no camera zoom, no text, no watermarks, seamless loop matching first and last frame.

### Encoding Commands (after exporting `raw-wafula.mp4`)

```bash
# Optimised H.264 MP4 for Safari / iOS / general fallback
ffmpeg -y -i raw-wafula.mp4 -an -vf "scale=960:536:flags=lanczos,fps=24" \
  -c:v libx264 -profile:v main -pix_fmt yuv420p -crf 26 -preset slow \
  -movflags +faststart public/media/wafula-hero-loop.mp4

# Optimised VP9 WebM for Chrome / Android / Firefox
ffmpeg -y -i raw-wafula.mp4 -an -vf "scale=960:536:flags=lanczos,fps=24" \
  -c:v libvpx-vp9 -b:v 0 -crf 35 -row-mt 1 -deadline good \
  public/media/wafula-hero-loop.webm

# Matching poster frame (frame 0)
ffmpeg -y -i public/media/wafula-hero-loop.mp4 -frames:v 1 -q:v 4 \
  public/media/wafula-hero-poster.jpg
```
