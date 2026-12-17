import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Hand,
  HelpCircle,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Presentation,
  Radio,
  Send,
  Shield,
  Users,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { useLowData } from '../../context/LowDataContext';
import { useDocs } from '../../hooks/useDocs';
import { normalizeFormConfig } from '../../lib/formQuizTypes';
import { convertPresentationToSlides } from '../../lib/slideConverter';
import { GlassCard, Pill, Sheet } from '../ui';

interface ParticipantState {
  peerId: string;
  name: string;
  role: 'teacher' | 'learner';
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
}

interface ChatMessageItem {
  id: string;
  peerId: string;
  name: string;
  role: 'teacher' | 'learner';
  text: string;
  ts: number;
}

interface LiveQuizPayload {
  id: string;
  question: string;
  options: string[];
  correctOption?: string;
}

interface LiveMeetRoomProps {
  roomId: string;
  roomTitle: string;
  subjectLabel?: string;
  userName: string;
  userId: string;
  role: 'teacher' | 'learner';
  onLeave: () => void;
  onEndForAll?: () => Promise<void> | void;
}

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined;
  const turnUser = import.meta.env.VITE_TURN_USERNAME as string | undefined;
  const turnPass = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;
  if (turnUrl?.trim()) {
    servers.push({
      urls: turnUrl.trim(),
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnPass ? { credential: turnPass } : {}),
    });
  }
  return servers;
}

// [12] Google Meet-style In-App Live Classroom (WebRTC Audio/Video, Synced Slides, Live Quizzes, Low-Bandwidth Mode)
export function LiveMeetRoom({
  roomId,
  roomTitle,
  subjectLabel,
  userName,
  userId,
  role,
  onLeave,
  onEndForAll,
}: LiveMeetRoomProps) {
  const { showError, showSuccess } = useToast();
  const { dataSaver } = useLowData();
  const { docs: assignmentDocs } = useDocs('assignments');

  const isTeacher = role === 'teacher';
  const myPeerId = useMemo(
    () => `${userId || 'peer'}_${Math.random().toString(36).slice(2, 6)}`,
    [userId]
  );

  // [12] Media & Bandwidth controls
  const [lowBandwidth, setLowBandwidth] = useState<boolean>(dataSaver);
  const [micOn, setMicOn] = useState(isTeacher);
  const [camOn, setCamOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [allowLearnerCam, setAllowLearnerCam] = useState(false);
  const [connected, setConnected] = useState(false);

  // Room participants & remote streams
  const [participants, setParticipants] = useState<ParticipantState[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  // Slide state synced across room
  const [slidesHi, setSlidesHi] = useState<string[]>([]);
  const [slidesLo, setSlidesLo] = useState<string[]>([]);
  const [slideIndex, setSlideIndex] = useState(0);
  const [convertingSlides, setConvertingSlides] = useState(false);

  // Chat & Side Drawers
  const [drawerTab, setDrawerTab] = useState<'none' | 'participants' | 'chat' | 'quiz'>('none');
  const [chatMsgs, setChatMsgs] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');

  // In-class Live Quiz state
  const [activeQuiz, setActiveQuiz] = useState<LiveQuizPayload | null>(null);
  const [quizTally, setQuizTally] = useState<Record<string, string>>({});
  const [myQuizChoice, setMyQuizChoice] = useState<string>('');
  const [spotQPrompt, setSpotQPrompt] = useState('');
  const [spotQOpts, setSpotQOpts] = useState(['A', 'B', 'C', 'D']);
  const [spotQCorrect, setSpotQCorrect] = useState('A');

  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const savedFormQuizzes = useMemo(() => {
    const items: LiveQuizPayload[] = [];
    for (const doc of assignmentDocs) {
      const cfg = normalizeFormConfig(doc.body?.formConfig);
      if (!cfg?.isQuiz) continue;
      for (const q of cfg.questions) {
        if (q.options && q.options.length >= 2) {
          items.push({
            id: q.id,
            question: `${String(doc.body?.title ?? 'Quiz')}: ${q.prompt}`,
            options: q.options.slice(0, 6),
            correctOption: typeof q.answerKey === 'string' ? q.answerKey : undefined,
          });
        }
      }
    }
    return items.slice(0, 20);
  }, [assignmentDocs]);

  const attachTracksToPc = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const senders = pc.getSenders();
    for (const track of stream.getTracks()) {
      const alreadySending = senders.some((s) => s.track === track);
      if (!alreadySending) {
        pc.addTrack(track, stream);
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetPeerId: string, initiate: boolean) => {
      const existing = pcsRef.current.get(targetPeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
      pcsRef.current.set(targetPeerId, pc);
      attachTracksToPc(pc);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'ice',
            toPeerId: targetPeerId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (!stream) return;
        setRemoteStreams((prev) => ({ ...prev, [targetPeerId]: stream }));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          pcsRef.current.delete(targetPeerId);
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[targetPeerId];
            return next;
          });
        }
      };

      if (initiate) {
        void pc
          .createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendWs({ type: 'offer', toPeerId: targetPeerId, sdp: offer });
          })
          .catch(() => {
            // Peer negotiation fallback handled silently
          });
      }

      return pc;
    },
    [attachTracksToPc, sendWs]
  );

  // Initialize local mic stream safely on join (optional video added lazily when cam turned on)
  useEffect(() => {
    let cancelled = false;
    const initAudio = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getAudioTracks().forEach((t) => {
          t.enabled = micOn;
        });
        localStreamRef.current = stream;
        pcsRef.current.forEach((pc) => attachTracksToPc(pc));
      } catch {
        // Microphone unavailable or denied — listener/text/slide mode still works smoothly
      }
    };
    void initAudio();

    return () => {
      cancelled = true;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open WebSocket connection to /ws/live
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/ws/live`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      ws.send(
        JSON.stringify({
          type: 'join',
          roomId,
          peerId: myPeerId,
          name: userName,
          role,
          micOn,
          camOn: false,
        })
      );
    };

    ws.onmessage = async (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        const type = String(msg.type ?? '');

        if (type === 'participants') {
          const list = Array.isArray(msg.participants)
            ? (msg.participants as ParticipantState[])
            : [];
          setParticipants(list);
          setAllowLearnerCam(Boolean(msg.allowLearnerCam));
          if (Array.isArray(msg.slidesHi)) setSlidesHi(msg.slidesHi as string[]);
          if (Array.isArray(msg.slidesLo)) setSlidesLo(msg.slidesLo as string[]);
          if (typeof msg.slideIndex === 'number') setSlideIndex(msg.slideIndex);
          if ('activeQuiz' in msg) {
            setActiveQuiz((msg.activeQuiz as LiveQuizPayload | null) ?? null);
          }
          if (msg.quizTally && typeof msg.quizTally === 'object') {
            setQuizTally(msg.quizTally as Record<string, string>);
          }

          // Deterministic peer initiation to prevent offer glare
          for (const p of list) {
            if (p.peerId !== myPeerId && !pcsRef.current.has(p.peerId)) {
              const shouldInitiate = myPeerId > p.peerId;
              createPeerConnection(p.peerId, shouldInitiate);
            }
          }
          return;
        }

        if (type === 'offer') {
          const fromId = String(msg.fromPeerId ?? '');
          if (!fromId) return;
          const pc = createPeerConnection(fromId, false);
          await pc.setRemoteDescription(
            new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
          );
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({ type: 'answer', toPeerId: fromId, sdp: answer });
          return;
        }

        if (type === 'answer') {
          const fromId = String(msg.fromPeerId ?? '');
          const pc = pcsRef.current.get(fromId);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(
              new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
            );
          }
          return;
        }

        if (type === 'ice') {
          const fromId = String(msg.fromPeerId ?? '');
          const pc = pcsRef.current.get(fromId);
          if (pc && msg.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
          }
          return;
        }

        if (type === 'slide_sync') {
          if (Array.isArray(msg.slidesHi)) setSlidesHi(msg.slidesHi as string[]);
          if (Array.isArray(msg.slidesLo)) setSlidesLo(msg.slidesLo as string[]);
          if (typeof msg.slideIndex === 'number') setSlideIndex(msg.slideIndex);
          return;
        }

        if (type === 'chat_msg') {
          const item = msg as unknown as ChatMessageItem;
          setChatMsgs((prev) => [...prev.slice(-100), item]);
          return;
        }

        if (type === 'quiz_launch') {
          setActiveQuiz((msg.quiz as LiveQuizPayload) ?? null);
          setQuizTally((msg.quizTally as Record<string, string>) ?? {});
          setMyQuizChoice('');
          setDrawerTab('quiz');
          return;
        }

        if (type === 'quiz_tally') {
          setQuizTally((msg.quizTally as Record<string, string>) ?? {});
          return;
        }

        if (type === 'quiz_stop') {
          setActiveQuiz(null);
          return;
        }

        if (type === 'end_for_all') {
          showSuccess('The teacher ended the live class for everyone.');
          onLeave();
        }
      } catch {
        // Ignore malformed WS message
      }
    };

    ws.onclose = () => {
      setConnected(false);
    };

    const currentPcs = pcsRef.current;
    return () => {
      ws.close();
      wsRef.current = null;
      currentPcs.forEach((pc) => pc.close());
      currentPcs.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myPeerId, userName, role]);

  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    sendWs({ type: 'mic_state', micOn: next });
  };

  const toggleCamera = async () => {
    if (!isTeacher && !allowLearnerCam) {
      showError('Teacher has disabled learner cameras right now.');
      return;
    }
    if (lowBandwidth) {
      showError('Turn off Low-bandwidth mode to enable camera video.');
      return;
    }

    if (camOn) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });
      setCamOn(false);
      sendWs({ type: 'cam_state', camOn: false });
      return;
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: 15 },
      });
      const vTrack = videoStream.getVideoTracks()[0];
      if (!vTrack) return;
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([vTrack]);
      } else {
        localStreamRef.current.addTrack(vTrack);
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      // Renegotiate video track onto active peers
      pcsRef.current.forEach((pc, peerId) => {
        pc.addTrack(vTrack, localStreamRef.current!);
        void pc
          .createOffer()
          .then((o) => pc.setLocalDescription(o).then(() => o))
          .then((o) => sendWs({ type: 'offer', toPeerId: peerId, sdp: o }));
      });
      setCamOn(true);
      sendWs({ type: 'cam_state', camOn: true });
    } catch {
      showError('Camera permission denied or no camera found.');
    }
  };

  const toggleLowBandwidth = () => {
    const next = !lowBandwidth;
    setLowBandwidth(next);
    if (next && camOn) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });
      setCamOn(false);
      sendWs({ type: 'cam_state', camOn: false });
    }
  };

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    sendWs({ type: 'hand_raise', handRaised: next });
  };

  const handleSlideUpload = async (file: File | null) => {
    if (!file || !isTeacher) return;
    setConvertingSlides(true);
    try {
      const deck = await convertPresentationToSlides(file);
      if (deck.slidesHi.length === 0) {
        showError('No slides found in uploaded file.');
        return;
      }
      setSlidesHi(deck.slidesHi);
      setSlidesLo(deck.slidesLo);
      setSlideIndex(0);
      sendWs({
        type: 'slide_sync',
        slideIndex: 0,
        slidesHi: deck.slidesHi,
        slidesLo: deck.slidesLo,
      });
      showSuccess(`Loaded ${deck.slidesHi.length} slides for live presentation.`);
    } catch (err) {
      showError(err);
    } finally {
      setConvertingSlides(false);
    }
  };

  const goToSlide = (nextIdx: number) => {
    if (!isTeacher || slidesHi.length === 0) return;
    const clamped = Math.max(0, Math.min(slidesHi.length - 1, nextIdx));
    setSlideIndex(clamped);
    sendWs({ type: 'slide_sync', slideIndex: clamped });
  };

  const handleSendChat = (e: FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    sendWs({ type: 'chat_msg', text });
    setChatInput('');
  };

  const launchSpotQuiz = () => {
    const q = spotQPrompt.trim();
    const opts = spotQOpts.map((o) => o.trim()).filter(Boolean);
    if (!q || opts.length < 2) {
      showError('Enter a question and at least 2 options.');
      return;
    }
    sendWs({
      type: 'quiz_launch',
      quiz: {
        id: `liveq_${Date.now().toString(36)}`,
        question: q,
        options: opts,
        correctOption: spotQCorrect,
      },
    });
    setSpotQPrompt('');
  };

  const activeDeck = lowBandwidth && slidesLo.length > 0 ? slidesLo : slidesHi;
  const activeSlideSrc = activeDeck[slideIndex] ?? null;

  const sortedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (a.role !== b.role) return a.role === 'teacher' ? -1 : 1;
      if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [participants]);

  const raisedCount = participants.filter((p) => p.handRaised).length;
  const totalQuizResponses = Object.keys(quizTally).length;

  return (
    <div className="space-y-3 pb-6">
      {/* Top Room Header */}
      <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="ee" className="inline-flex items-center gap-1">
              <Radio className="h-3 w-3" aria-hidden="true" />
              <span>{connected ? 'LIVE' : 'Connecting...'}</span>
            </Pill>
            {subjectLabel && <Pill tone="me">{subjectLabel}</Pill>}
            {lowBandwidth && <Pill tone="ae">Low bandwidth</Pill>}
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate mt-1 font-[var(--font-head)]">
            {roomTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleLowBandwidth}
            className={`btn-tonal !min-h-[42px] !px-3 !text-xs inline-flex items-center gap-1.5 ${
              lowBandwidth ? '!bg-[var(--mh-ae-bg)] !text-[var(--mh-ae)]' : ''
            }`}
          >
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{lowBandwidth ? 'Audio-only' : 'Low data'}</span>
          </button>

          {isTeacher && (
            <label className="btn-primary !min-h-[42px] !px-3.5 !text-xs inline-flex items-center gap-1.5 cursor-pointer">
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{convertingSlides ? 'Converting...' : 'Share slides'}</span>
              <input
                type="file"
                accept=".pdf,.pptx,.ppt,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                className="sr-only"
                onChange={(e) => void handleSlideUpload(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>
      </GlassCard>

      {/* Main Stage: Synchronized Slide Deck OR Classroom Audio/Video Tiles */}
      <GlassCard padding="md" className="space-y-3 bg-[#0e1730] text-white border-white/10">
        {activeSlideSrc ? (
          <div className="space-y-2.5">
            <div className="relative rounded-[16px] overflow-hidden bg-white flex items-center justify-center aspect-video max-h-[60vh] mx-auto">
              <img
                src={activeSlideSrc}
                alt={`Slide ${slideIndex + 1} of ${activeDeck.length}`}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-bold num text-white/80">
                Slide {slideIndex + 1} of {activeDeck.length}
                {lowBandwidth ? ' (Low-res WebP)' : ''}
              </span>

              {isTeacher && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={slideIndex === 0}
                    onClick={() => goToSlide(slideIndex - 1)}
                    className="min-h-[40px] px-3 rounded-[12px] bg-white/15 hover:bg-white/25 text-white font-bold disabled:opacity-40 inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={slideIndex >= activeDeck.length - 1}
                    onClick={() => goToSlide(slideIndex + 1)}
                    className="min-h-[40px] px-3 rounded-[12px] bg-white/15 hover:bg-white/25 text-white font-bold disabled:opacity-40 inline-flex items-center gap-1"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="py-10 text-center space-y-2">
            <Presentation className="h-10 w-10 mx-auto text-white/60" aria-hidden="true" />
            <p className="text-sm font-bold">
              {isTeacher
                ? 'Tap "Share slides" above to present a PDF or PowerPoint (.pptx) deck live.'
                : 'Audio live room connected. Waiting for teacher to share slides or launch a quiz.'}
            </p>
            <p className="text-xs text-white/70">
              {participants.length} in room · WebRTC peer audio active
            </p>
          </div>
        )}

        {/* Hidden Audio Elements for Remote Peer WebRTC Audio + Optional Video Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10">
          {/* Self Preview Tile */}
          <div className="rounded-[12px] bg-white/10 p-2 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-bold truncate">{userName} (You)</p>
              <p className="text-[10px] text-white/70">
                {micOn ? 'Mic on' : 'Muted'} {handRaised ? '· Hand raised' : ''}
              </p>
            </div>
            {camOn && !lowBandwidth && (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="h-12 w-16 rounded bg-black object-cover shrink-0"
              />
            )}
          </div>

          {participants
            .filter((p) => p.peerId !== myPeerId)
            .map((p) => {
              const stream = remoteStreams[p.peerId];
              return (
                <div
                  key={p.peerId}
                  className="rounded-[12px] bg-white/10 p-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">
                      {p.name} {p.role === 'teacher' ? '(Host)' : ''}
                    </p>
                    <p className="text-[10px] text-white/70">
                      {p.micOn ? 'Mic on' : 'Muted'} {p.handRaised ? '· Hand up' : ''}
                    </p>
                  </div>
                  {stream && (
                    <RemoteMediaElement
                      stream={stream}
                      showVideo={p.camOn && !lowBandwidth}
                    />
                  )}
                </div>
              );
            })}
        </div>
      </GlassCard>

      {/* Google Meet-style Bottom Control Bar */}
      <GlassCard padding="sm" className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={toggleMic}
          className={`min-h-[46px] px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
            micOn
              ? 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-text)]'
              : 'bg-[var(--mh-be)] text-white'
          }`}
        >
          {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          <span>{micOn ? 'Mute' : 'Unmute'}</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleCamera()}
          className={`min-h-[46px] px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
            camOn
              ? 'bg-[var(--mh-primary)] text-white'
              : 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-text)]'
          }`}
        >
          {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          <span>{camOn ? 'Cam on' : 'Camera'}</span>
        </button>

        {!isTeacher && (
          <button
            type="button"
            onClick={toggleHandRaise}
            className={`min-h-[46px] px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
              handRaised
                ? 'bg-[#d9a21b] text-white'
                : 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-text)]'
            }`}
          >
            <Hand className="h-4 w-4" />
            <span>{handRaised ? 'Lower hand' : 'Raise hand'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            setDrawerTab((t) => (t === 'participants' ? 'none' : 'participants'))
          }
          className="btn-tonal !min-h-[46px] !px-3.5 !rounded-full text-xs inline-flex items-center gap-1.5"
        >
          <Users className="h-4 w-4" />
          <span>
            People ({participants.length}
            {raisedCount > 0 ? ` · ${raisedCount} hand` : ''})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'chat' ? 'none' : 'chat'))}
          className="btn-tonal !min-h-[46px] !px-3.5 !rounded-full text-xs inline-flex items-center gap-1.5"
        >
          <MessageSquare className="h-4 w-4" />
          <span>Chat ({chatMsgs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'quiz' ? 'none' : 'quiz'))}
          className={`btn-tonal !min-h-[46px] !px-3.5 !rounded-full text-xs inline-flex items-center gap-1.5 ${
            activeQuiz ? '!bg-[#0b6e47] !text-white' : ''
          }`}
        >
          <HelpCircle className="h-4 w-4" />
          <span>{activeQuiz ? 'Live Quiz ON' : 'Quiz'}</span>
        </button>

        <button
          type="button"
          onClick={onLeave}
          className="min-h-[46px] px-4 rounded-full bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-extrabold inline-flex items-center gap-1.5"
        >
          <PhoneOff className="h-4 w-4" />
          <span>Leave</span>
        </button>

        {isTeacher && onEndForAll && (
          <button
            type="button"
            onClick={() => {
              sendWs({ type: 'end_for_all' });
              void onEndForAll();
            }}
            className="min-h-[46px] px-4 rounded-full bg-[var(--mh-be)] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <span>End for all</span>
          </button>
        )}
      </GlassCard>

      {/* Participants Drawer Sheet */}
      <Sheet
        open={drawerTab === 'participants'}
        onClose={() => setDrawerTab('none')}
        title={`Participants (${participants.length})`}
      >
        <div className="space-y-3">
          {isTeacher && (
            <label className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--mh-line)] p-3 cursor-pointer">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Shield className="h-4 w-4 text-[var(--mh-primary)]" />
                <span>Allow learners to turn on cameras</span>
              </div>
              <input
                type="checkbox"
                checked={allowLearnerCam}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAllowLearnerCam(next);
                  sendWs({ type: 'host_allow_cam', allowLearnerCam: next });
                }}
                className="h-4 w-4 accent-[#0029b7]"
              />
            </label>
          )}

          <div className="divide-y divide-[var(--mh-line)]">
            {sortedParticipants.map((p) => (
              <div key={p.peerId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--mh-text)]">
                  {p.name} {p.peerId === myPeerId ? '(You)' : ''}
                </span>
                <div className="flex items-center gap-1.5">
                  {p.handRaised && <Pill tone="ae">Hand up</Pill>}
                  <Pill tone={p.role === 'teacher' ? 'ee' : 'me'}>
                    {p.role === 'teacher' ? 'Host' : p.micOn ? 'Mic on' : 'Muted'}
                  </Pill>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Sheet>

      {/* In-Class Chat Drawer Sheet */}
      <Sheet
        open={drawerTab === 'chat'}
        onClose={() => setDrawerTab('none')}
        title="Classroom chat"
      >
        <div className="space-y-3">
          <div className="max-h-64 overflow-y-auto space-y-2 rounded-[14px] bg-[var(--mh-bg)]/60 p-3">
            {chatMsgs.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)] text-center py-4">
                No chat messages yet.
              </p>
            ) : (
              chatMsgs.map((m) => (
                <div key={m.id} className="text-xs space-y-0.5">
                  <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {m.role === 'teacher' ? 'Teacher' : m.name}:{' '}
                  </span>
                  <span className="text-[var(--mh-text)]">{m.text}</span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="flex items-center gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Send a message to the class..."
              className="flex-1 !text-sm"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="btn-primary !min-h-[44px] !px-4"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </Sheet>

      {/* In-Class Live Quiz Drawer Sheet */}
      <Sheet
        open={drawerTab === 'quiz'}
        onClose={() => setDrawerTab('none')}
        title="In-class live quiz"
      >
        <div className="space-y-4">
          {activeQuiz ? (
            <div className="space-y-3">
              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {activeQuiz.question}
              </p>

              <div className="space-y-2">
                {activeQuiz.options.map((opt) => {
                  const votes = Object.values(quizTally).filter((v) => v === opt).length;
                  const pct =
                    totalQuizResponses > 0
                      ? Math.round((votes / totalQuizResponses) * 100)
                      : 0;
                  const chosen = myQuizChoice === opt;

                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setMyQuizChoice(opt);
                        sendWs({ type: 'quiz_answer', option: opt });
                      }}
                      className={`w-full text-left rounded-[14px] border p-3 space-y-1.5 transition-colors ${
                        chosen
                          ? 'border-[var(--mh-primary)] bg-[rgba(0,41,183,.10)]'
                          : 'border-[var(--mh-line)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{opt}</span>
                        {(isTeacher || myQuizChoice) && (
                          <span className="num text-[var(--mh-muted)]">
                            {votes} ({pct}%)
                          </span>
                        )}
                      </div>
                      {(isTeacher || myQuizChoice) && (
                        <div className="h-1.5 w-full rounded-full bg-[var(--mh-line)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--mh-primary)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {isTeacher && (
                <button
                  type="button"
                  onClick={() => sendWs({ type: 'quiz_stop' })}
                  className="btn-tonal w-full !min-h-[44px] !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs"
                >
                  Close active quiz
                </button>
              )}
            </div>
          ) : isTeacher ? (
            <div className="space-y-4">
              {savedFormQuizzes.length > 0 && (
                <div className="space-y-2">
                  <span className="mh-label block">Launch from saved quiz questions</span>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {savedFormQuizzes.map((sq) => (
                      <button
                        key={sq.id}
                        type="button"
                        onClick={() => sendWs({ type: 'quiz_launch', quiz: sq })}
                        className="w-full text-left rounded-[12px] border border-[var(--mh-line)] px-3 py-2 text-xs font-bold hover:border-[var(--mh-primary)]"
                      >
                        {sq.question}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2.5 border-t border-[var(--mh-line)] pt-3">
                <span className="mh-label block">Or create an on-the-spot quiz</span>
                <input
                  type="text"
                  value={spotQPrompt}
                  onChange={(e) => setSpotQPrompt(e.target.value)}
                  placeholder="Enter live question..."
                  className="w-full !text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  {spotQOpts.map((opt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setSpotQOpts((prev) =>
                          prev.map((o, i) => (i === idx ? e.target.value : o))
                        )
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="!text-xs"
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={spotQCorrect}
                    onChange={(e) => setSpotQCorrect(e.target.value)}
                    className="!text-xs w-40"
                  >
                    {spotQOpts.map((opt, idx) => (
                      <option key={idx} value={opt}>
                        Correct: {opt || `Opt ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={launchSpotQuiz}
                    className="btn-primary !min-h-[42px] !px-4 !text-xs"
                  >
                    Launch live
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--mh-muted)] text-center py-6">
              Waiting for the teacher to launch a live quiz...
            </p>
          )}
        </div>
      </Sheet>
    </div>
  );
}

function RemoteMediaElement({
  stream,
  showVideo,
}: {
  stream: MediaStream;
  showVideo: boolean;
}) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <video
      ref={mediaRef}
      autoPlay
      playsInline
      className={
        showVideo
          ? 'h-12 w-16 rounded bg-black object-cover shrink-0'
          : 'sr-only h-0 w-0'
      }
    />
  );
}
