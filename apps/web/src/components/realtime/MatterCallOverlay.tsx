'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneCall,
  PhoneOff,
  ShieldCheck,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { ApiClientError, callsApi, type CallSessionDTO } from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function describeMediaError(err: unknown): string {
  if (!(err instanceof Error)) return 'Unable to access microphone or camera.';
  const name = err.name || '';
  const msg = err.message || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /permission/i.test(msg)) {
    return 'Microphone or camera permission was denied by your browser. Please allow access and retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /not found/i.test(msg)) {
    return 'No working microphone or camera device was detected on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone or camera is currently in use by another application.';
  }
  return msg || 'Unable to connect to real-time media.';
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface MatterCallOverlayProps {
  currentUserId: string;
  outgoingCall: CallSessionDTO | null;
  onClearOutgoing: () => void;
  onCallEnded?: (conversationId: string, reason?: string) => void;
  onNotice?: (message: string) => void;
}

export function MatterCallOverlay({
  currentUserId,
  outgoingCall,
  onClearOutgoing,
  onCallEnded,
  onNotice,
}: MatterCallOverlayProps) {
  const [incomingCall, setIncomingCall] = useState<CallSessionDTO | null>(null);
  const [activeCall, setActiveCall] = useState<CallSessionDTO | null>(null);
  const [ringingOutgoing, setRingingOutgoing] = useState<CallSessionDTO | null>(outgoingCall);

  const [connState, setConnState] = useState<string>('Connecting…');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [busyAction, setBusyAction] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCallRef = useRef<CallSessionDTO | null>(null);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    if (outgoingCall) {
      setRingingOutgoing(outgoingCall);
    }
  }, [outgoingCall]);

  const cleanupMedia = useCallback(() => {
    pendingIceRef.current = [];
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    setMicMuted(false);
    setCamOff(false);
    setScreenSharing(false);
    setMediaError(null);
    setElapsedSec(0);
    setConnState('Connecting…');
  }, []);

  const ensurePeerConnection = useCallback(
    async (call: CallSessionDTO): Promise<RTCPeerConnection> => {
      if (pcRef.current) return pcRef.current;

      const socket = connectInquireSocket();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (ev) => {
        const stream = ev.streams[0];
        if (stream) {
          stream.getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track);
            }
          });
        } else {
          remoteStream.addTrack(ev.track);
        }
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
          void remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
          void remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          socket.emit('webrtc:ice-candidate', {
            callId: call.id,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'connected') setConnState('Connected · Encrypted P2P');
        else if (st === 'connecting') setConnState('Connecting media…');
        else if (st === 'disconnected') setConnState('Reconnecting…');
        else if (st === 'failed') {
          setConnState('Connection failed');
          setMediaError('Peer media connection could not be established on this network.');
        }
      };

      // Capture real local audio/video tracks
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('This browser does not support WebRTC media devices on this origin.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: call.callType === 'VIDEO' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current && call.callType === 'VIDEO') {
        localVideoRef.current.srcObject = stream;
        void localVideoRef.current.play().catch(() => {});
      }
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      return pc;
    },
    [],
  );

  // Start WebRTC offer as caller once activeCall begins
  const initiateWebRtcAsCaller = useCallback(
    async (call: CallSessionDTO) => {
      try {
        const socket = connectInquireSocket();
        const pc = await ensurePeerConnection(call);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', { callId: call.id, sdp: offer });
      } catch (err) {
        setMediaError(describeMediaError(err));
      }
    },
    [ensurePeerConnection],
  );

  // Restore active/ringing call on mount + subscribe to Socket.IO signaling
  useEffect(() => {
    const socket = connectInquireSocket();

    callsApi
      .active()
      .then(({ call }) => {
        if (!call) return;
        if (call.status === 'RINGING') {
          if (call.caller.id === currentUserId) setRingingOutgoing(call);
          else setIncomingCall(call);
        } else if (call.status === 'ACTIVE') {
          setActiveCall(call);
        }
      })
      .catch(() => {});

    const onIncoming = ({ call }: { call: CallSessionDTO }) => {
      if (call.callee.id === currentUserId) {
        setIncomingCall(call);
      }
    };

    const onAccepted = ({ call }: { callId: string; call: CallSessionDTO }) => {
      setIncomingCall((prev) => (prev?.id === call.id ? null : prev));
      setRingingOutgoing((prev) => (prev?.id === call.id ? null : prev));
      onClearOutgoing();
      setActiveCall(call);
      if (call.caller.id === currentUserId) {
        void initiateWebRtcAsCaller(call);
      }
    };

    const onDeclined = ({ call }: { callId: string; call: CallSessionDTO }) => {
      setRingingOutgoing((prev) => (prev?.id === call.id ? null : prev));
      setIncomingCall((prev) => (prev?.id === call.id ? null : prev));
      onClearOutgoing();
      if (call.caller.id === currentUserId) {
        onNotice?.(`${call.callee.displayName} declined the ${call.callType.toLowerCase()} call.`);
      }
      onCallEnded?.(call.conversationId, 'declined');
    };

    const onCancelled = ({ call }: { callId: string; call: CallSessionDTO }) => {
      setIncomingCall((prev) => (prev?.id === call.id ? null : prev));
      setRingingOutgoing((prev) => (prev?.id === call.id ? null : prev));
      onClearOutgoing();
      if (call.callee.id === currentUserId) {
        onNotice?.(`${call.caller.displayName} cancelled the call.`);
      }
      onCallEnded?.(call.conversationId, 'cancelled');
    };

    const onEnded = ({ call, reason }: { callId: string; reason?: string; call: CallSessionDTO }) => {
      if (activeCallRef.current?.id === call.id) {
        cleanupMedia();
        setActiveCall(null);
      }
      setIncomingCall((prev) => (prev?.id === call.id ? null : prev));
      setRingingOutgoing((prev) => (prev?.id === call.id ? null : prev));
      onClearOutgoing();
      if (reason === 'ring_timeout') {
        onNotice?.('No answer — call timed out after 45 seconds.');
      } else {
        onNotice?.('Call ended.');
      }
      onCallEnded?.(call.conversationId, reason);
    };

    const onOffer = async ({
      callId,
      sdp,
    }: {
      callId: string;
      sdp: RTCSessionDescriptionInit;
    }) => {
      const current = activeCallRef.current;
      if (!current || current.id !== callId) return;
      try {
        const pc = await ensurePeerConnection(current);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const cand of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { callId, sdp: answer });
      } catch (err) {
        setMediaError(describeMediaError(err));
      }
    };

    const onAnswer = async ({
      callId,
      sdp,
    }: {
      callId: string;
      sdp: RTCSessionDescriptionInit;
    }) => {
      const pc = pcRef.current;
      if (!pc || activeCallRef.current?.id !== callId) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const cand of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIceRef.current = [];
      } catch (err) {
        setMediaError(describeMediaError(err));
      }
    };

    const onIce = async ({
      callId,
      candidate,
    }: {
      callId: string;
      candidate: RTCIceCandidateInit;
    }) => {
      if (activeCallRef.current?.id !== callId || !candidate) return;
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingIceRef.current.push(candidate);
        return;
      }
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:declined', onDeclined);
    socket.on('call:cancelled', onCancelled);
    socket.on('call:ended', onEnded);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIce);

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:declined', onDeclined);
      socket.off('call:cancelled', onCancelled);
      socket.off('call:ended', onEnded);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIce);
    };
  }, [
    currentUserId,
    cleanupMedia,
    ensurePeerConnection,
    initiateWebRtcAsCaller,
    onCallEnded,
    onClearOutgoing,
    onNotice,
  ]);

  // Live duration timer while active
  useEffect(() => {
    if (!activeCall) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeCall]);

  // Attach local video element once active call mounts
  useEffect(() => {
    if (activeCall && localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      void localVideoRef.current.play().catch(() => {});
    }
    if (activeCall && remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      void remoteVideoRef.current.play().catch(() => {});
    }
    if (activeCall && remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      void remoteAudioRef.current.play().catch(() => {});
    }
  }, [activeCall]);

  const handleAccept = async () => {
    if (!incomingCall || busyAction) return;
    setBusyAction(true);
    try {
      const { call } = await callsApi.accept(incomingCall.id);
      setIncomingCall(null);
      setActiveCall(call);
      // Callee prepares local media so it's ready as soon as caller's offer arrives
      await ensurePeerConnection(call).catch((err) => {
        setMediaError(describeMediaError(err));
      });
    } catch (err) {
      onNotice?.(err instanceof ApiClientError ? err.message : 'Unable to accept call.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDecline = async () => {
    if (!incomingCall || busyAction) return;
    setBusyAction(true);
    try {
      await callsApi.decline(incomingCall.id);
      setIncomingCall(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelOutgoing = async () => {
    if (!ringingOutgoing || busyAction) return;
    setBusyAction(true);
    try {
      await callsApi.cancel(ringingOutgoing.id);
      setRingingOutgoing(null);
      onClearOutgoing();
    } finally {
      setBusyAction(false);
    }
  };

  const handleEndActive = async () => {
    if (!activeCall || busyAction) return;
    setBusyAction(true);
    const id = activeCall.id;
    const convId = activeCall.conversationId;
    cleanupMedia();
    setActiveCall(null);
    try {
      await callsApi.end(id);
      onCallEnded?.(convId, 'ended');
    } catch {
      // ignore if already ended
    } finally {
      setBusyAction(false);
    }
  };

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  };

  const toggleScreenShare = async () => {
    const pc = pcRef.current;
    if (!pc || !activeCall || activeCall.callType !== 'VIDEO') return;

    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && camTrack) {
        await sender.replaceTrack(camTrack);
      }
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setScreenSharing(false);
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = displayStream;
      const screenTrack = displayStream.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }
      screenTrack.onended = () => {
        void toggleScreenShare();
      };
      setScreenSharing(true);
    } catch {
      // User dismissed screen picker
    }
  };

  const peerName = activeCall
    ? activeCall.caller.id === currentUserId
      ? activeCall.callee.displayName
      : activeCall.caller.displayName
    : '';

  return (
    <>
      {/* 1. OUTGOING RINGING BANNER */}
      {ringingOutgoing && !activeCall && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-[110] w-[min(360px,calc(100vw-24px))] rounded-2xl border border-white/15 bg-[#101c2c] p-4 text-white shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-300 animate-pulse">
                {ringingOutgoing.callType === 'VIDEO' ? (
                  <Video className="h-5 w-5" />
                ) : (
                  <PhoneCall className="h-5 w-5" />
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  Calling {ringingOutgoing.callee.displayName}…
                </p>
                <p className="truncate text-xs text-slate-300">
                  {ringingOutgoing.matterReferenceCode} ·{' '}
                  {ringingOutgoing.callType === 'VIDEO' ? 'Video Call' : 'Audio Call'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCancelOutgoing()}
              disabled={busyAction}
              className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {/* 2. INCOMING CALL MODAL */}
      {incomingCall && !activeCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incoming call"
          className="fixed inset-0 z-[120] grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#101c2c] p-6 text-center text-white shadow-2xl space-y-5">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-500/20 text-emerald-300 ring-8 ring-emerald-500/10 animate-pulse">
              {incomingCall.callType === 'VIDEO' ? (
                <Video className="h-7 w-7" />
              ) : (
                <Phone className="h-7 w-7" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#c7a66a]">
                Incoming {incomingCall.callType === 'VIDEO' ? 'Video' : 'Audio'} Call ·{' '}
                {incomingCall.matterReferenceCode}
              </p>
              <h2 className="text-xl font-semibold">{incomingCall.caller.displayName}</h2>
              <p className="text-xs text-slate-300">{incomingCall.matterTitle}</p>
            </div>
            <p className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] text-slate-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              <span>Private Matter Call · Not Recorded</span>
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => void handleDecline()}
                disabled={busyAction}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-rose-600 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-700"
              >
                <PhoneOff className="h-4 w-4" />
                <span>Decline</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAccept()}
                disabled={busyAction}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Phone className="h-4 w-4" />
                <span>Accept</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. ACTIVE AUDIO / VIDEO CALL ROOM */}
      {activeCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Active call room"
          className="fixed inset-0 z-[130] flex flex-col bg-[#0b131e] text-white"
        >
          {/* Top bar */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
            <div>
              <p className="text-sm font-semibold flex items-center gap-2">
                <span>{peerName}</span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] text-[#c7a66a]">
                  {activeCall.matterReferenceCode}
                </span>
              </p>
              <p className="text-xs text-slate-400">
                {activeCall.matterTitle} · {connState} · {formatTimer(elapsedSec)}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Not Recorded</span>
              </span>
            </div>
          </header>

          {/* Media error banner */}
          {mediaError && (
            <div className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{mediaError}</span>
              </div>
              <button type="button" onClick={() => setMediaError(null)} aria-label="Dismiss">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Main stage */}
          <div className="relative flex-1 overflow-hidden p-4 sm:p-6 grid place-items-center">
            <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

            {activeCall.callType === 'VIDEO' ? (
              <div className="relative h-full w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-[#142032]">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="h-full w-full object-cover"
                />
                {/* Picture-in-picture local video */}
                <div className="absolute bottom-4 right-4 h-36 w-52 overflow-hidden rounded-2xl border border-white/20 bg-black shadow-xl sm:h-40 sm:w-60">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`h-full w-full object-cover ${camOff ? 'opacity-20' : ''}`}
                  />
                  <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px]">
                    You {micMuted ? '(Muted)' : ''}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-5 text-center">
                <div className="grid h-28 w-28 place-items-center rounded-full bg-[#17263a] text-3xl font-bold text-[#c7a66a] ring-8 ring-white/5">
                  {peerName
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('')}
                </div>
                <div>
                  <h2 className="text-2xl font-semibold">{peerName}</h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Audio Consultation · {formatTimer(elapsedSec)}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{connState}</p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom control bar */}
          <footer className="flex items-center justify-center gap-3 border-t border-white/10 px-5 py-4">
            <button
              type="button"
              onClick={toggleMic}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition-colors ${
                micMuted ? 'bg-amber-500 text-black' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              <span>{micMuted ? 'Unmute' : 'Mute'}</span>
            </button>

            {activeCall.callType === 'VIDEO' && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition-colors ${
                    camOff ? 'bg-amber-500 text-black' : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {camOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  <span>{camOff ? 'Camera Off' : 'Camera On'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleScreenShare()}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition-colors max-sm:hidden ${
                    screenSharing
                      ? 'bg-[#315b91] text-white'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <MonitorUp className="h-4 w-4" />
                  <span>{screenSharing ? 'Stop Share' : 'Share Screen'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleEndActive()}
              disabled={busyAction}
              className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-6 py-3 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <PhoneOff className="h-4 w-4" />
              <span>End Call</span>
            </button>
          </footer>
        </div>
      )}
    </>
  );
}
