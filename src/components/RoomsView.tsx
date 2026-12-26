import React, { useEffect, useRef, useState } from 'react';
import EmojiPicker from 'emoji-picker-react';
import {
  Clock,
  Coins,
  Eye,
  EyeOff,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  PhoneOff,
  Plus,
  Send,
  ShieldAlert,
  Smile,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { computeFileCid } from '../lib/crypto';
import { formatBytes, KINDNESS_BLOCKLIST } from '../lib/seedData';
import { CustomEmoji, Room, RoomMember, RoomMessage, SharedFileItem } from '../lib/types';

interface RoomsViewProps {
  rooms: Room[];
  activeRoom: Room;
  onSelectRoom: (roomId: string) => void;
  onCreateRoom: (name: string, topic: string, kind: Room['kind']) => Promise<void>;
  messages: RoomMessage[];
  onSendMessage: (text: string, kind?: RoomMessage['kind']) => Promise<void>;
  onReact: (messageId: string, glyph: string) => void;
  onUpdateRoomPolicy: (roomId: string, patch: Partial<Pick<Room, 'disappearSeconds' | 'slowModeSeconds' | 'kindnessFilter'>>) => void;
  members: RoomMember[];
  customEmojis: CustomEmoji[];
  onCreateEmoji: (shortcode: string, label: string, glyph: string, accent: string) => Promise<void>;
  onShareFile: (file: SharedFileItem) => Promise<void>;
  onSendTip: (toName: string, amountUsd: number) => Promise<void>;
  onLogModeration: (action: 'mute' | 'kick' | 'delete' | 'report', targetName: string, reason: string) => Promise<void>;
  currentUserId: string;
  currentUserName: string;
  onVoiceSignal: (payload: Record<string, unknown>) => void;
  incomingSignal: Record<string, unknown> | null;
  onNotify: (title: string, body: string, tone?: 'neutral' | 'accent' | 'warn' | 'danger') => void;
}

const DISAPPEAR_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '10s', seconds: 10 },
  { label: '30s', seconds: 30 },
  { label: '5m', seconds: 300 },
  { label: '1h', seconds: 3600 },
];

export const RoomsView: React.FC<RoomsViewProps> = ({
  rooms,
  activeRoom,
  onSelectRoom,
  onCreateRoom,
  messages,
  onSendMessage,
  onReact,
  onUpdateRoomPolicy,
  members,
  customEmojis,
  onCreateEmoji,
  onShareFile,
  onSendTip,
  onLogModeration,
  currentUserId,
  currentUserName,
  onVoiceSignal,
  incomingSignal,
  onNotify,
}) => {
  const [draft, setDraft] = useState('');
  const [showCipher, setShowCipher] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [showNewEmoji, setShowNewEmoji] = useState(false);
  const [newEmojiGlyph, setNewEmojiGlyph] = useState('★');
  const [newEmojiCode, setNewEmojiCode] = useState('');
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomTopic, setRoomTopic] = useState('');
  const [roomKind, setRoomKind] = useState<Room['kind']>('chat');
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [tipTarget, setTipTarget] = useState<string | null>(null);
  const [tipAmount, setTipAmount] = useState(1);
  const [lastSentAt, setLastSentAt] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());

  // Voice & Video state (real getUserMedia + Web Audio level meter + WebRTC signaling)
  const [inVoice, setInVoice] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoom.id]);

  // Real WebRTC signaling handler
  useEffect(() => {
    if (!incomingSignal || !inVoice) return;
    const type = String(incomingSignal.type || '');
    const fromClientId = String(incomingSignal.fromClientId || '');
    if (!fromClientId) return;

    const ensurePeer = () => {
      if (peerRef.current) return peerRef.current;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      localStreamRef.current?.getTracks().forEach((track) => {
        if (localStreamRef.current) pc.addTrack(track, localStreamRef.current);
      });
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          onVoiceSignal({ type: 'webrtc:ice', targetClientId: fromClientId, candidate: e.candidate });
        }
      };
      pc.ontrack = (e) => {
        if (remoteVideoRef.current && e.streams[0]) {
          remoteVideoRef.current.srcObject = e.streams[0];
        }
      };
      peerRef.current = pc;
      return pc;
    };

    const run = async () => {
      try {
        if (type === 'webrtc:peer-joined') {
          const pc = ensurePeer();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          onVoiceSignal({ type: 'webrtc:offer', targetClientId: fromClientId, sdp: offer });
        } else if (type === 'webrtc:offer' && incomingSignal.sdp) {
          const pc = ensurePeer();
          await pc.setRemoteDescription(new RTCSessionDescription(incomingSignal.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          onVoiceSignal({ type: 'webrtc:answer', targetClientId: fromClientId, sdp: answer });
        } else if (type === 'webrtc:answer' && incomingSignal.sdp && peerRef.current) {
          await peerRef.current.setRemoteDescription(new RTCSessionDescription(incomingSignal.sdp as RTCSessionDescriptionInit));
        } else if (type === 'webrtc:ice' && incomingSignal.candidate && peerRef.current) {
          await peerRef.current.addIceCandidate(new RTCIceCandidate(incomingSignal.candidate as RTCIceCandidateInit));
        } else if (type === 'webrtc:peer-left' && peerRef.current) {
          peerRef.current.close();
          peerRef.current = null;
          if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        }
      } catch {
        // Ignore transient signaling race conditions
      }
    };
    void run();
  }, [incomingSignal, inVoice, onVoiceSignal]);

  const stopVoice = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setInVoice(false);
    setCameraOn(false);
    setMicMuted(false);
    setAudioLevel(0);
    onVoiceSignal({ type: 'voice:state', inVoice: false, muted: false, cameraOn: false });
  };

  useEffect(() => () => stopVoice(), []);

  const joinVoice = async (withVideo: boolean) => {
    setMediaError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      setInVoice(true);
      setCameraOn(withVideo);
      setMicMuted(false);

      // Live Web Audio speaking meter
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, n) => sum + n, 0) / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 140) * 100)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      onVoiceSignal({ type: 'voice:state', inVoice: true, muted: false, cameraOn: withVideo });
      onNotify(withVideo ? 'Video channel joined' : 'Voice channel joined', `Live in ${activeRoom.name}.`, 'accent');
    } catch {
      setMediaError('Microphone or camera access was unavailable. Check browser permissions to start a call.');
    }
  };

  const toggleMic = () => {
    const nextMuted = !micMuted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
    onVoiceSignal({ type: 'voice:state', inVoice: true, muted: nextMuted, cameraOn });
  };

  const toggleCamera = async () => {
    if (!inVoice) {
      await joinVoice(true);
      return;
    }
    const videoTracks = localStreamRef.current?.getVideoTracks() || [];
    if (videoTracks.length === 0 && !cameraOn) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const track = vidStream.getVideoTracks()[0];
        localStreamRef.current?.addTrack(track);
        peerRef.current?.addTrack(track, localStreamRef.current!);
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
        setCameraOn(true);
        onVoiceSignal({ type: 'voice:state', inVoice: true, muted: micMuted, cameraOn: true });
      } catch {
        setMediaError('Could not enable camera on this device.');
      }
      return;
    }
    const nextCam = !cameraOn;
    videoTracks.forEach((t) => {
      t.enabled = nextCam;
    });
    setCameraOn(nextCam);
    onVoiceSignal({ type: 'voice:state', inVoice: true, muted: micMuted, cameraOn: nextCam });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;

    if (activeRoom.slowModeSeconds > 0) {
      const waitMs = activeRoom.slowModeSeconds * 1000 - (Date.now() - lastSentAt);
      if (waitMs > 0) {
        onNotify('Slow mode active', `Wait ${Math.ceil(waitMs / 1000)}s before sending another message.`, 'warn');
        return;
      }
    }

    if (activeRoom.kindnessFilter) {
      const lowered = trimmed.toLowerCase();
      if (KINDNESS_BLOCKLIST.some((w) => lowered.includes(w))) {
        onNotify('Kindness filter paused this message', 'Try phrasing that a bit more warmly to keep the room welcoming.', 'warn');
        return;
      }
    }

    setDraft('');
    setLastSentAt(Date.now());
    await onSendMessage(trimmed, 'text');
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const buf = await file.arrayBuffer();
    const cid = await computeFileCid(buf);
    const localUrl = URL.createObjectURL(file);
    const shared: SharedFileItem = {
      id: `file-${Date.now()}`,
      ownerId: currentUserId,
      ownerName: currentUserName,
      cid,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      roomId: activeRoom.id,
      encrypted: true,
      createdAt: new Date().toISOString(),
      localUrl,
    };
    await onShareFile(shared);
    await onSendMessage(`Shared encrypted file: ${file.name} (${formatBytes(file.size)}) · CID ${cid.slice(0, 18)}…`, 'file');
  };

  const visibleMessages = messages.filter((m) => !m.expiresAtMs || m.expiresAtMs > nowTick);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Room header */}
      <div
        className="flex flex-wrap items-center justify-between gap-4 border-b px-6 py-4"
        style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="font-display truncate text-lg font-semibold">{activeRoom.name}</h1>
            <span className="hidden text-xs whitespace-nowrap sm:inline" style={{ color: 'var(--kith-text-muted)' }}>
              {activeRoom.topic}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
            <Lock className="h-3 w-3 shrink-0" style={{ color: 'var(--kith-accent)' }} />
            <span className="font-mono whitespace-nowrap">AES-256-GCM · {activeRoom.keyFingerprint}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {activeRoom.disappearSeconds > 0 ? `Expires in ${activeRoom.disappearSeconds}s` : 'Persistent'}
            </span>
            {activeRoom.slowModeSeconds > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Slow mode {activeRoom.slowModeSeconds}s</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCipher((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              background: showCipher ? 'var(--kith-accent-soft)' : 'var(--kith-surface-elevated)',
              color: showCipher ? 'var(--kith-accent)' : 'var(--kith-text-secondary)',
            }}
            title="Toggle between decrypted text and raw encrypted payload"
          >
            {showCipher ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showCipher ? 'Hide ciphertext' : 'Inspect ciphertext'}
          </button>

          {!inVoice ? (
            <>
              <button
                type="button"
                onClick={() => void joinVoice(false)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors"
                style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
              >
                <Volume2 className="h-3.5 w-3.5" />
                Voice
              </button>
              <button
                type="button"
                onClick={() => void joinVoice(true)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors"
                style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
              >
                <Video className="h-3.5 w-3.5" />
                Video call
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={stopVoice}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap"
              style={{ background: 'var(--kith-danger)', color: '#fff' }}
            >
              <PhoneOff className="h-3.5 w-3.5" />
              Leave call
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSidePanel((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors"
            style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text-secondary)' }}
            aria-label="Toggle room details"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="font-mono">{members.length || 1}</span>
          </button>
        </div>
      </div>

      {/* Room selector strip */}
      <div
        className="flex items-center gap-2 overflow-x-auto border-b px-6 py-2.5"
        style={{ borderColor: 'var(--kith-border-subtle)', background: 'var(--kith-bg)' }}
      >
        {rooms.map((r) => {
          const active = r.id === activeRoom.id;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelectRoom(r.id)}
              className="rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
              style={{
                background: active ? 'var(--kith-surface-elevated)' : 'transparent',
                color: active ? 'var(--kith-text)' : 'var(--kith-text-muted)',
                border: active ? '1px solid var(--kith-border)' : '1px solid transparent',
              }}
            >
              {r.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowNewRoom((v) => !v)}
          className="ml-auto flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
          style={{ color: 'var(--kith-accent)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          New room
        </button>
      </div>

      {showNewRoom && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!roomName.trim()) return;
            await onCreateRoom(roomName.trim(), roomTopic.trim() || 'Open encrypted conversation.', roomKind);
            setRoomName('');
            setRoomTopic('');
            setShowNewRoom(false);
          }}
          className="flex flex-wrap items-center gap-3 border-b px-6 py-3"
          style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
        >
          <input
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="Room name"
            className="min-w-[160px] flex-1 rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
          />
          <input
            value={roomTopic}
            onChange={(e) => setRoomTopic(e.target.value)}
            placeholder="Short friendly topic"
            className="min-w-[200px] flex-[2] rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
          />
          <select
            value={roomKind}
            onChange={(e) => setRoomKind(e.target.value as Room['kind'])}
            className="rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
          >
            <option value="chat">Chat</option>
            <option value="voice">Voice</option>
            <option value="dating">Dating</option>
            <option value="games">Games</option>
          </select>
          <button
            type="submit"
            className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
            style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
          >
            Create room
          </button>
        </form>
      )}

      {/* Main split: messages + optional context panel */}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Active voice/video stage */}
          {(inVoice || mediaError) && (
            <div
              className="border-b px-6 py-4"
              style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
            >
              {mediaError && (
                <p className="text-xs" style={{ color: 'var(--kith-warn)' }}>
                  {mediaError}
                </p>
              )}
              {inVoice && (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    <div className="relative h-16 w-28 overflow-hidden rounded-lg" style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)' }}>
                      <video ref={localVideoRef} autoPlay muted playsInline className={`h-full w-full object-cover ${cameraOn ? 'opacity-100' : 'opacity-0'}`} />
                      {!cameraOn && (
                        <div className="absolute inset-0 flex items-center justify-center text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                          Audio only
                        </div>
                      )}
                    </div>
                    <div className="relative hidden h-16 w-28 overflow-hidden rounded-lg sm:block" style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)' }}>
                      <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
                      <div className="pointer-events-none absolute bottom-1 left-1.5 text-[10px]" style={{ color: 'var(--kith-text-muted)' }}>
                        Peer
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium">Connected to {activeRoom.name}</div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full" style={{ background: 'var(--kith-border)' }}>
                          <div
                            className="h-full transition-transform duration-100"
                            style={{
                              width: `${audioLevel}%`,
                              background: 'var(--kith-accent)',
                            }}
                          />
                        </div>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                          {micMuted ? 'Muted' : `${audioLevel}%`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleMic}
                      className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap"
                      style={{
                        background: micMuted ? 'var(--kith-warn)' : 'var(--kith-surface-elevated)',
                        color: micMuted ? '#111' : 'var(--kith-text)',
                      }}
                    >
                      {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      {micMuted ? 'Unmute' : 'Mute'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleCamera()}
                      className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap"
                      style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                    >
                      {cameraOn ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                      {cameraOn ? 'Camera off' : 'Camera on'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Message stream */}
          <div className="flex-1 overflow-y-auto px-6 py-6">
            {visibleMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <div
                  className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl"
                  style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
                >
                  <Lock className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
                </div>
                <p className="font-display text-sm font-semibold">End-to-end encrypted room ready</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed" style={{ color: 'var(--kith-text-muted)' }}>
                  Messages are sealed in your browser with AES-256-GCM before leaving this device. Say hello to break the ice.
                </p>
              </div>
            ) : (
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {visibleMessages.map((msg) => {
                  const isMine = msg.authorId === currentUserId;
                  const timeLeftSec = msg.expiresAtMs ? Math.max(0, Math.ceil((msg.expiresAtMs - nowTick) / 1000)) : null;
                  const timeStr = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  return (
                    <div key={msg.id} className="group flex flex-col gap-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-medium" style={{ color: isMine ? 'var(--kith-accent)' : 'var(--kith-text)' }}>
                          {msg.authorName}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--kith-text-muted)' }}>·</span>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                          {timeStr}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--kith-text-muted)' }}>·</span>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                          {formatBytes(msg.sizeBytes)}
                        </span>
                        {timeLeftSec !== null && (
                          <>
                            <span aria-hidden="true" style={{ color: 'var(--kith-text-muted)' }}>·</span>
                            <span className="font-mono text-[11px]" style={{ color: 'var(--kith-warn)' }}>
                              {timeLeftSec}s left
                            </span>
                          </>
                        )}
                      </div>

                      <div
                        className="rounded-lg px-4 py-3 text-sm leading-relaxed"
                        style={{
                          background: msg.kind === 'tip' ? 'var(--kith-accent-soft)' : 'var(--kith-surface)',
                          border: '1px solid var(--kith-border)',
                        }}
                      >
                        {showCipher ? (
                          <div className="font-mono text-xs break-all" style={{ color: 'var(--kith-text-secondary)' }}>
                            iv:{msg.iv.slice(0, 12)}… · ct:{msg.ciphertext}
                          </div>
                        ) : (
                          <p className="whitespace-pre-wrap break-words">{msg.plaintext || '[Decrypting…]'}</p>
                        )}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        {msg.reactions &&
                          Object.entries(msg.reactions).map(([glyph, users]) => (
                            <button
                              key={glyph}
                              type="button"
                              onClick={() => onReact(msg.id, glyph)}
                              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-xs transition-colors"
                              style={{
                                background: 'var(--kith-surface-elevated)',
                                border: '1px solid var(--kith-border)',
                                color: 'var(--kith-text-secondary)',
                              }}
                            >
                              <span>{glyph}</span>
                              <span className="font-mono text-[11px]">{users.length}</span>
                            </button>
                          ))}
                        <div className="flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          {customEmojis.slice(0, 4).map((em) => (
                            <button
                              key={em.id}
                              type="button"
                              onClick={() => onReact(msg.id, em.glyph)}
                              className="rounded px-1.5 py-0.5 text-xs hover:opacity-100"
                              style={{ color: 'var(--kith-text-muted)' }}
                              title={`React :${em.shortcode}:`}
                            >
                              {em.glyph}
                            </button>
                          ))}
                          <button
  type="button"
  onClick={() => setReactionPickerFor((current) => current === msg.id ? null : msg.id)}
  className="rounded px-1.5 py-0.5 text-xs hover:opacity-100"
  style={{ color: 'var(--kith-text-muted)' }}
  title="Choose an emoji reaction"
>
  <Smile className="h-4 w-4" />
</button>
                          {!isMine && (
                            <button
                              type="button"
                              onClick={() => setTipTarget(msg.authorName)}
                              className="ml-1 text-[11px] hover:underline"
                              style={{ color: 'var(--kith-accent)' }}
                            >
                              Tip
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onLogModeration('report', msg.authorName, `Flagged message in ${activeRoom.name}`)}
                            className="ml-1 text-[11px] hover:underline"
                            style={{ color: 'var(--kith-text-muted)' }}
                          >
                            Report
                          </button>
                        </div>
                      </div>
 {reactionPickerFor === msg.id && (
  <div className="mt-2">
    <div className="mb-2 flex justify-end">
      <button
        type="button"
        onClick={() => setReactionPickerFor(null)}
        className="rounded-md px-3 py-1 text-xs"
        style={{ color: 'var(--kith-text-muted)' }}
      >
        Close ✕
      </button>
    </div>
    <EmojiPicker                                         
                            onEmojiClick={(emojiData) => {
                              onReact(msg.id, emojiData.emoji);
                              setReactionPickerFor(null);
                            }}
                            width="100%"
                            height={350}
                            searchPlaceHolder="Search emojis..."
                            previewConfig={{ showPreview: false }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={scrollEndRef} />
              </div>
            )}
          </div>

          {/* Inline quick tip prompt */}
          {tipTarget && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3"
              style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface-elevated)' }}
            >
              <div className="flex items-center gap-2 text-xs">
                <Coins className="h-3.5 w-3.5" style={{ color: 'var(--kith-accent)' }} />
                <span>Send a friendly tip to <strong>{tipTarget}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                {[0.5, 1, 5].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTipAmount(amt)}
                    className="rounded-md px-2.5 py-1 font-mono text-xs"
                    style={{
                      background: tipAmount === amt ? 'var(--kith-accent)' : 'var(--kith-bg)',
                      color: tipAmount === amt ? 'var(--kith-accent-ink)' : 'var(--kith-text)',
                    }}
                  >
                    ${amt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={async () => {
                    await onSendTip(tipTarget, tipAmount);
                    setTipTarget(null);
                  }}
                  className="rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap"
                  style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                >
                  Confirm tip
                </button>
                <button
                  type="button"
                  onClick={() => setTipTarget(null)}
                  className="px-2 py-1 text-xs"
                  style={{ color: 'var(--kith-text-muted)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Emoji drawer */}
          {showEmojiPicker && (
            <div
              className="border-t px-6 py-3"
              style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
            >
              <div className="mx-auto mb-3 max-w-3xl">
  <EmojiPicker
    onEmojiClick={(emojiData) => {
      setDraft((prev) => `${prev}${prev ? ' ' : ''}${emojiData.emoji}`);
      setShowEmojiPicker(false);
    }}
    width="100%"
    height={350}
    searchPlaceHolder="Search emojis..."
    previewConfig={{ showPreview: false }}
  />
</div>
              <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
                {customEmojis.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => `${prev}${prev ? ' ' : ''}${em.glyph}`);
                      setShowEmojiPicker(false);
                    }}
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors"
                    style={{ background: 'var(--kith-surface-elevated)', border: '1px solid var(--kith-border)' }}
                  >
                    <span style={{ color: em.accent }}>{em.glyph}</span>
                    <span className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                      :{em.shortcode}:
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowNewEmoji((v) => !v)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
                  style={{ color: 'var(--kith-accent)' }}
                >
                  + Create emoji
                </button>
              </div>
              {showNewEmoji && (
                <div className="mx-auto mt-3 flex max-w-3xl flex-wrap items-center gap-2">
                  <input
                    value={newEmojiGlyph}
                    onChange={(e) => setNewEmojiGlyph(e.target.value.slice(0, 4))}
                    placeholder="Glyph"
                    className="w-16 rounded-md px-2.5 py-1.5 text-center text-sm outline-none"
                    style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)' }}
                  />
                  <input
                    value={newEmojiCode}
                    onChange={(e) => setNewEmojiCode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20))}
                    placeholder="shortcode (e.g. cozy)"
                    className="flex-1 rounded-md px-3 py-1.5 text-xs outline-none"
                    style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)' }}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newEmojiCode || !newEmojiGlyph) return;
                      await onCreateEmoji(newEmojiCode, newEmojiCode, newEmojiGlyph, '#38c69a');
                      setNewEmojiCode('');
                      setShowNewEmoji(false);
                    }}
                    className="rounded-md px-3 py-1.5 text-xs font-semibold"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    Save emoji
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="border-t px-6 py-4"
            style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
          >
            <div className="mx-auto flex max-w-3xl items-center gap-2">
              <input ref={fileInputRef} type="file" onChange={handleFilePick} className="hidden" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors"
                style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text-secondary)' }}
                title="Share decentralized encrypted file (SHA-256 CID)"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors"
                style={{
                  background: showEmojiPicker ? 'var(--kith-accent-soft)' : 'var(--kith-surface-elevated)',
                  color: showEmojiPicker ? 'var(--kith-accent)' : 'var(--kith-text-secondary)',
                }}
                title="Custom emojis"
              >
                <Smile className="h-4 w-4" />
              </button>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Message ${activeRoom.name} (encrypted before sending)…`}
                className="h-10 min-w-0 flex-1 rounded-lg px-4 text-sm outline-none"
                style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold whitespace-nowrap transition-opacity disabled:opacity-40"
                style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </div>
          </form>
        </div>

        {/* Right room details & moderation drawer */}
        {showSidePanel && (
          <aside
            className="hidden w-72 shrink-0 flex-col border-l p-5 xl:flex"
            style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--kith-text-secondary)' }}>
                <Clock className="h-3.5 w-3.5" />
                Disappearing timer
              </div>
              <div className="mt-2.5 grid grid-cols-5 gap-1">
                {DISAPPEAR_OPTIONS.map((opt) => {
                  const selected = activeRoom.disappearSeconds === opt.seconds;
                  return (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => onUpdateRoomPolicy(activeRoom.id, { disappearSeconds: opt.seconds })}
                      className="rounded-md py-1.5 font-mono text-[11px] transition-colors"
                      style={{
                        background: selected ? 'var(--kith-accent)' : 'var(--kith-bg)',
                        color: selected ? 'var(--kith-accent-ink)' : 'var(--kith-text-muted)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--kith-border-subtle)' }}>
              <div className="flex items-center justify-between text-xs">
                <span style={{ color: 'var(--kith-text-secondary)' }}>Kindness filter</span>
                <button
                  type="button"
                  onClick={() => onUpdateRoomPolicy(activeRoom.id, { kindnessFilter: !activeRoom.kindnessFilter })}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    background: activeRoom.kindnessFilter ? 'var(--kith-accent-soft)' : 'var(--kith-bg)',
                    color: activeRoom.kindnessFilter ? 'var(--kith-accent)' : 'var(--kith-text-muted)',
                  }}
                >
                  {activeRoom.kindnessFilter ? 'On' : 'Off'}
                </button>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span style={{ color: 'var(--kith-text-secondary)' }}>Slow mode</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRoomPolicy(activeRoom.id, {
                      slowModeSeconds: activeRoom.slowModeSeconds === 0 ? 5 : 0,
                    })
                  }
                  className="rounded-md px-2.5 py-1 font-mono text-[11px] font-medium"
                  style={{
                    background: activeRoom.slowModeSeconds > 0 ? 'var(--kith-accent-soft)' : 'var(--kith-bg)',
                    color: activeRoom.slowModeSeconds > 0 ? 'var(--kith-accent)' : 'var(--kith-text-muted)',
                  }}
                >
                  {activeRoom.slowModeSeconds > 0 ? '5s' : 'Off'}
                </button>
              </div>
            </div>

            <div className="mt-6 flex-1 border-t pt-5" style={{ borderColor: 'var(--kith-border-subtle)' }}>
              <div className="text-xs font-medium" style={{ color: 'var(--kith-text-secondary)' }}>
                Active in room ({Math.max(members.length, 1)})
              </div>
              <div className="mt-3 flex flex-col gap-3">
                {(members.length > 0
                  ? members
                  : [{ clientId: 'self', userId: currentUserId, displayName: currentUserName, avatarUrl: '', inVoice, muted: micMuted, cameraOn }]
                ).map((member) => (
                  <div key={member.clientId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{member.displayName}</div>
                      <div className="text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                        {member.inVoice ? (member.cameraOn ? 'In video' : member.muted ? 'Voice · muted' : 'In voice') : 'Listening'}
                      </div>
                    </div>
                    {member.userId !== currentUserId && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTipTarget(member.displayName)}
                          className="text-[11px] hover:underline"
                          style={{ color: 'var(--kith-accent)' }}
                        >
                          Tip
                        </button>
                        <button
                          type="button"
                          onClick={() => void onLogModeration('mute', member.displayName, 'Muted via room quick action')}
                          title="Mute member"
                          style={{ color: 'var(--kith-text-muted)' }}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
