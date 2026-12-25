import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Gamepad2,
  HardDrive,
  Heart,
  LogOut,
  Menu,
  MessageSquare,
  Shield,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FilesView } from './components/FilesView';
import { GamesView } from './components/GamesView';
import { MatchView } from './components/MatchView';
import { ModerationView } from './components/ModerationView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RoomsView } from './components/RoomsView';
import { VerifyView } from './components/VerifyView';
import { WalletView } from './components/WalletView';
import {
  computeKeyFingerprint,
  decryptMessage,
  deriveRoomKey,
  deriveWalletAddress,
  encryptMessage,
  ZkProofRecord,
} from './lib/crypto';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  DEFAULT_CUSTOM_EMOJIS,
  DEFAULT_ROOMS,
  HERO_LOUNGE_IMAGE,
} from './lib/seedData';
import {
  CustomEmoji,
  LedgerEntry,
  MatchCandidate,
  ModerationEntry,
  NavSection,
  PayoutRequest,
  PokerViewState,
  Room,
  RoomMember,
  RoomMessage,
  SharedFileItem,
  ThemeId,
  ToastNotice,
  TriviaViewState,
} from './lib/types';

const RATE_PER_MB_USD = 0.0025;

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}> = [
  { id: 'rooms', label: 'Rooms', icon: MessageSquare },
  { id: 'match', label: 'Friends & Match', icon: Heart },
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'files', label: 'Files', icon: HardDrive },
  { id: 'wallet', label: 'Wallet & Payouts', icon: Wallet },
  { id: 'verify', label: 'Verify & Privacy', icon: ShieldCheck },
  { id: 'moderation', label: 'Moderation', icon: Shield },
];

function KithWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<NavSection>('rooms');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem('kith-theme') as ThemeId | null;
    return saved && ['obsidian', 'slate', 'ember', 'paper'].includes(saved) ? saved : 'obsidian';
  });

  // Identity & profile state
  const currentUserId = user?.uid || 'guest-local';
  const currentUserName = user?.displayName || 'Guest';
  const [userBio, setUserBio] = useState('Here to meet thoughtful people, play a few casual games, and enjoy honest conversation.');
  const [userInterests, setUserInterests] = useState<string[]>(['Music', 'Trivia', 'Coffee', 'Privacy tech']);
  const [userLookingFor, setUserLookingFor] = useState<'friends' | 'dating' | 'both' | 'gaming'>('both');
  const [walletAddress, setWalletAddress] = useState('0x0000000000000000000000000000000000000000');
  const [zkProof, setZkProof] = useState<ZkProofRecord | null>(null);
  const [pushEnabled, setPushEnabled] = useState(
    () => typeof Notification !== 'undefined' && Notification.permission === 'granted',
  );

  // Rooms & messages
  const [rooms, setRooms] = useState<Room[]>(DEFAULT_ROOMS);
  const [activeRoomId, setActiveRoomId] = useState<string>('hearth');
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, RoomMessage[]>>({});
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(DEFAULT_CUSTOM_EMOJIS);

  // Community, files, moderation (real signed-in members only)
  const [candidates, setCandidates] = useState<MatchCandidate[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [connectedIds, setConnectedIds] = useState<string[]>([]);
  const [sharedFiles, setSharedFiles] = useState<SharedFileItem[]>([]);
  const [modLogs, setModLogs] = useState<ModerationEntry[]>([]);

  // Wallet, bandwidth metering & payouts
  const [balanceUsdc, setBalanceUsdc] = useState(0);
  const [totalMbTransferred, setTotalMbTransferred] = useState(0);
  const [earningsUsd, setEarningsUsd] = useState(0);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [payoutMethod, setPayoutMethod] = useState<PayoutRequest['method']>('bank_ach');
  const [payoutAccountLabel, setPayoutAccountLabel] = useState('');
  const [payoutThresholdUsd, setPayoutThresholdUsd] = useState(10);

  // Live games & WebRTC signaling
  const [clientId, setClientId] = useState('');
  const [poker, setPoker] = useState<PokerViewState | null>(null);
  const [trivia, setTrivia] = useState<TriviaViewState | null>(null);
  const [incomingSignal, setIncomingSignal] = useState<Record<string, unknown> | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  const roomKeysRef = useRef<Map<string, CryptoKey>>(new Map());
  activeRoomIdRef.current = activeRoomId;

  const activeRoom = rooms.find((r) => r.id === activeRoomId) || rooms[0];

  const notify = useCallback((title: string, body: string, tone: ToastNotice['tone'] = 'neutral') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, body, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      document.hidden
    ) {
      new Notification(title, { body });
    }
  }, []);

  // Apply custom theme & Tailwind .dark class together
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'paper') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
    localStorage.setItem('kith-theme', theme);
  }, [theme]);

  // Dynamic canonical & og:url SEO tags
  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrl) {
      ogUrl = document.createElement('meta');
      ogUrl.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrl);
    }
    ogUrl.content = canonicalUrl;
  }, []);

  // Verify returning live payment sessions (Paystack / Stripe)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const provider = params.get('payment_provider');
    const reference = params.get('payment_ref') || params.get('session_id');
    if (!provider || !reference) return;

    const processedKey = `kith-paid-${reference}`;
    if (localStorage.getItem(processedKey)) {
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    const verify = async () => {
      try {
        const resp = await fetch(
          `/api/payments/verify?provider=${encodeURIComponent(provider)}&reference=${encodeURIComponent(reference)}`,
        );
        const data = await resp.json();
        if (resp.ok && data.paid && typeof data.amount === 'number' && data.amount > 0) {
          localStorage.setItem(processedKey, '1');
          setSection('wallet');
          setBalanceUsdc((prev) => prev + data.amount);
          await recordBandwidthAndLedger(
            0,
            data.amount,
            'tip_received',
            `Verified ${data.provider} top-up (${data.currency})`,
          );
          if (user) {
            void updateDoc(doc(db, 'users', user.uid), {
              balanceUsdc: increment(data.amount),
              updatedAt: new Date().toISOString(),
            }).catch(() => undefined);
          }
          notify('Payment verified', `Added ${data.amount.toFixed(2)} ${data.currency} to your wallet.`, 'accent');
        }
      } catch {
        notify('Verification pending', 'Could not verify payment return yet.', 'warn');
      } finally {
        window.history.replaceState({}, '', window.location.pathname);
      }
    };
    void verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  // Derive deterministic local wallet address from uid
  useEffect(() => {
    void deriveWalletAddress(currentUserId).then(setWalletAddress);
  }, [currentUserId]);

  const getRoomKey = useCallback(async (roomId: string): Promise<CryptoKey> => {
    const cached = roomKeysRef.current.get(roomId);
    if (cached) return cached;
    const key = await deriveRoomKey(roomId);
    roomKeysRef.current.set(roomId, key);
    return key;
  }, []);

  const addDecryptedMessage = useCallback(
    async (roomId: string, rawMsg: RoomMessage) => {
      const key = await getRoomKey(roomId);
      const plaintext = await decryptMessage(key, rawMsg.ciphertext, rawMsg.iv);
      const hydrated: RoomMessage = { ...rawMsg, plaintext };
      setMessagesByRoom((prev) => {
        const list = prev[roomId] || [];
        if (list.some((m) => m.id === hydrated.id)) return prev;
        return { ...prev, [roomId]: [...list, hydrated] };
      });
    },
    [getRoomKey],
  );

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setPreviewMode(false);
      }
    });
    return unsub;
  }, []);

  // Sync user docs + community data from Firestore when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;

    const bootstrapUser = async () => {
      const now = new Date().toISOString();
      try {
        const derivedAddr = await deriveWalletAddress(uid);
        const profileRef = doc(db, 'publicProfiles', uid);
        const userRef = doc(db, 'users', uid);

        const existingProfiles = await getDocs(query(collection(db, 'publicProfiles'), limit(20)));
        const hasSelf = existingProfiles.docs.some((d) => d.id === uid);
        if (!hasSelf) {
          await setDoc(profileRef, {
            uid,
            displayName: (user.displayName || 'Friend').slice(0, 80),
            handle: (user.email?.split('@')[0] || uid.slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'member',
            bio: userBio.slice(0, 400),
            lookingFor: userLookingFor,
            avatarUrl: user.photoURL || '',
            themePreference: theme,
            zkVerified: false,
            zkCommitment: '',
            updatedAt: now,
          });
          await setDoc(userRef, {
            uid,
            email: (user.email || '').slice(0, 200),
            walletAddress: derivedAddr,
            balanceUsdc: 0,
            totalMbTransferred: 0,
            earningsUsd: 0,
            payoutMethod: 'bank_ach',
            payoutAccountLabel: '',
            payoutThresholdUsd: 10,
            createdAt: now,
            updatedAt: now,
          });
        }

        const remoteProfiles: MatchCandidate[] = existingProfiles.docs
          .filter((d) => d.id !== uid)
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              displayName: String(data.displayName || 'Member'),
              handle: String(data.handle || 'member'),
              bio: String(data.bio || ''),
              interests: Array.isArray(data.interests) ? data.interests : [],
              lookingFor: (data.lookingFor || 'friends') as MatchCandidate['lookingFor'],
              avatarUrl: String(data.avatarUrl || ''),
              zkVerified: Boolean(data.zkVerified),
            };
          });
        setCandidates(remoteProfiles);

        // Load user's saved ledger & payouts
        const ledgerSnap = await getDocs(
          query(collection(db, 'users', uid, 'ledger'), where('ownerId', '==', uid), limit(30)),
        );
        setLedger(
          ledgerSnap.docs
            .map((d) => d.data() as LedgerEntry)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        );

        const payoutsSnap = await getDocs(
          query(collection(db, 'users', uid, 'payouts'), where('ownerId', '==', uid), limit(20)),
        );
        setPayouts(
          payoutsSnap.docs
            .map((d) => d.data() as PayoutRequest)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        );
      } catch (err) {
        console.warn('Firestore bootstrap skipped:', err);
      }
    };

    void bootstrapUser();

    // Live private user doc listener
    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        if (typeof d.balanceUsdc === 'number') setBalanceUsdc(d.balanceUsdc);
        if (typeof d.totalMbTransferred === 'number') setTotalMbTransferred(d.totalMbTransferred);
        if (typeof d.earningsUsd === 'number') setEarningsUsd(d.earningsUsd);
        if (d.payoutMethod) setPayoutMethod(d.payoutMethod as PayoutRequest['method']);
        if (typeof d.payoutAccountLabel === 'string') setPayoutAccountLabel(d.payoutAccountLabel);
        if (typeof d.payoutThresholdUsd === 'number') setPayoutThresholdUsd(d.payoutThresholdUsd);
      },
      (err) => {
        console.warn('User snapshot error:', err);
      },
    );

    // Live friendships listener (scoped strictly to requesterId == uid)
    const unsubFriends = onSnapshot(
      query(collection(db, 'friendships'), where('requesterId', '==', uid), limit(50)),
      (snap) => {
        setConnectedIds(snap.docs.map((d) => String(d.data().targetId)));
      },
      (err) => console.warn('Friends snapshot error:', err),
    );

    // Live shared files listener
    const unsubFiles = onSnapshot(
      query(collection(db, 'sharedFiles'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        setSharedFiles((prev) => {
          const localUrls = new Map(prev.filter((f) => f.localUrl).map((f) => [f.id, f.localUrl!]));
          return snap.docs.map((d) => {
            const data = d.data() as SharedFileItem;
            return { ...data, localUrl: localUrls.get(data.id) };
          });
        });
      },
      (err) => console.warn('Files snapshot error:', err),
    );

    // Live real member directory listener
    const unsubDirectory = onSnapshot(
      query(collection(db, 'publicProfiles'), limit(50)),
      (snap) => {
        const list: MatchCandidate[] = snap.docs
          .filter((d) => d.id !== uid)
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              displayName: String(data.displayName || 'Member'),
              handle: String(data.handle || 'member'),
              bio: String(data.bio || ''),
              interests: Array.isArray(data.interests) ? data.interests : [],
              lookingFor: (data.lookingFor || 'friends') as MatchCandidate['lookingFor'],
              avatarUrl: String(data.avatarUrl || ''),
              zkVerified: Boolean(data.zkVerified),
            };
          });
        setCandidates(list);
      },
      (err) => console.warn('Directory snapshot error:', err),
    );

    return () => {
      unsubUser();
      unsubFriends();
      unsubFiles();
      unsubDirectory();
    };
  }, [authReady, user]);

  // Live encrypted messages listener for active room when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    const roomPath = `rooms/${activeRoomId}/messages`;
    const q = query(collection(db, roomPath), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            void addDecryptedMessage(activeRoomId, change.doc.data() as RoomMessage);
          }
        });
      },
      (err) => {
        // Room doc may not yet exist in Firestore for freshly created local preview rooms
        console.warn('Room messages listener:', err.message);
      },
    );
    return unsub;
  }, [authReady, user, activeRoomId, addDecryptedMessage]);

  // Real-time WebSocket connection (same origin port 3000) with auto-reconnect
  useEffect(() => {
    if (!user && !previewMode) return;
    let closedByCleanup = false;
    let retryTimer: number | null = null;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: activeRoomIdRef.current,
            userId: currentUserId,
            displayName: currentUserName,
            avatarUrl: user?.photoURL || '',
          }),
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const type = String(msg.type || '');
        if (type === 'connected') {
          if (msg.clientId) setClientId(String(msg.clientId));
          if (msg.poker) setPoker(msg.poker as PokerViewState);
          if (msg.trivia) setTrivia(msg.trivia as TriviaViewState);
          const meter = msg.meter as { totalMb?: number } | undefined;
          if (meter && typeof meter.totalMb === 'number') {
            setTotalMbTransferred((prev) => Math.max(prev, meter.totalMb!));
          }
        } else if (type === 'presence:update' && Array.isArray(msg.members)) {
          setMembers(msg.members as RoomMember[]);
        } else if (type === 'room:history' && Array.isArray(msg.messages)) {
          const rid = String(msg.roomId || activeRoomIdRef.current);
          for (const m of msg.messages as RoomMessage[]) {
            void addDecryptedMessage(rid, m);
          }
        } else if (type === 'chat:message' && msg.message) {
          const rid = String(msg.roomId || activeRoomIdRef.current);
          void addDecryptedMessage(rid, msg.message as RoomMessage);
          notify('New encrypted message', `Activity in ${rid}.`, 'accent');
        } else if (type === 'chat:reaction') {
          const rid = String(msg.roomId || activeRoomIdRef.current);
          const messageId = String(msg.messageId || '');
          const glyph = String(msg.glyph || '');
          const reactor = String(msg.userId || '');
          setMessagesByRoom((prev) => ({
            ...prev,
            [rid]: (prev[rid] || []).map((m) => {
              if (m.id !== messageId) return m;
              const existing = m.reactions?.[glyph] || [];
              const nextUsers = existing.includes(reactor)
                ? existing.filter((u) => u !== reactor)
                : [...existing, reactor];
              return { ...m, reactions: { ...(m.reactions || {}), [glyph]: nextUsers } };
            }),
          }));
        } else if (type === 'tip:sent') {
          notify('Tip sent', `${msg.fromName} tipped ${msg.toName} $${Number(msg.amount || 1).toFixed(2)}.`, 'accent');
        } else if (type === 'meter:update' && typeof msg.totalMb === 'number') {
          const nextMb = msg.totalMb;
          setTotalMbTransferred((prev) => Math.max(prev, nextMb));
        } else if (type === 'poker:state' && msg.state) {
          setPoker(msg.state as PokerViewState);
        } else if (type === 'trivia:state' && msg.state) {
          setTrivia(msg.state as TriviaViewState);
        } else if (type.startsWith('webrtc:')) {
          setIncomingSignal({ ...msg, _seq: Date.now() });
        } else if (type === 'file:announce' && msg.file) {
          const incomingFile = msg.file as SharedFileItem;
          setSharedFiles((prev) => (prev.some((f) => f.id === incomingFile.id) ? prev : [incomingFile, ...prev]));
        }
      };

      ws.onclose = () => {
        if (!closedByCleanup) {
          retryTimer = window.setTimeout(connect, 1800);
        }
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, [user, previewMode, currentUserId, currentUserName, addDecryptedMessage, notify]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const handleSelectRoom = (roomId: string) => {
    setActiveRoomId(roomId);
    sendWs({
      type: 'room:join',
      roomId,
      userId: currentUserId,
      displayName: currentUserName,
      avatarUrl: user?.photoURL || '',
    });
  };

  const recordBandwidthAndLedger = async (mbDelta: number, amountUsd: number, kind: LedgerEntry['kind'], description: string) => {
    const entry: LedgerEntry = {
      id: `l-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ownerId: currentUserId,
      kind,
      amountUsd,
      mbDelta,
      description: description.slice(0, 240),
      createdAt: new Date().toISOString(),
    };
    setLedger((prev) => [entry, ...prev].slice(0, 40));
    const nextMb = totalMbTransferred + mbDelta;
    const nextEarn = kind === 'mb_earning' ? earningsUsd + amountUsd : earningsUsd;
    setTotalMbTransferred(nextMb);
    setEarningsUsd(nextEarn);

    if (user) {
      try {
        await setDoc(doc(db, 'users', user.uid, 'ledger', entry.id), entry);
        await updateDoc(doc(db, 'users', user.uid), {
          totalMbTransferred: nextMb,
          earningsUsd: nextEarn,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('Ledger sync deferred:', err);
      }
    }
  };

  const handleSendMessage = async (text: string, kind: RoomMessage['kind'] = 'text') => {
    const key = await getRoomKey(activeRoom.id);
    const { ciphertext, iv, sizeBytes } = await encryptMessage(key, text);
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const expiresAtMs = activeRoom.disappearSeconds > 0 ? Date.now() + activeRoom.disappearSeconds * 1000 : undefined;

    const msgObj: RoomMessage = {
      id,
      roomId: activeRoom.id,
      authorId: currentUserId,
      authorName: currentUserName,
      ciphertext,
      iv,
      keyFingerprint: activeRoom.keyFingerprint,
      sizeBytes,
      kind,
      ...(expiresAtMs ? { expiresAtMs } : {}),
      createdAt: now,
    };

    // Optimistic local decrypted render
    setMessagesByRoom((prev) => ({
      ...prev,
      [activeRoom.id]: [...(prev[activeRoom.id] || []), { ...msgObj, plaintext: text }],
    }));

    // Live WebSocket broadcast (ciphertext only!)
    sendWs({ type: 'chat:message', roomId: activeRoom.id, message: msgObj });

    // Meter exact MB into revenue ledger
    const mbDelta = Math.max(sizeBytes / (1024 * 1024), 0.001);
    await recordBandwidthAndLedger(mbDelta, mbDelta * RATE_PER_MB_USD, 'mb_earning', `Encrypted message in ${activeRoom.name}`);

    // Persist ciphertext to Firestore if signed in
    if (user) {
      try {
        await setDoc(doc(db, 'rooms', activeRoom.id, 'messages', id), {
          id: msgObj.id,
          roomId: msgObj.roomId,
          authorId: msgObj.authorId,
          authorName: msgObj.authorName,
          ciphertext: msgObj.ciphertext,
          iv: msgObj.iv,
          keyFingerprint: msgObj.keyFingerprint,
          sizeBytes: msgObj.sizeBytes,
          kind: msgObj.kind,
          ...(expiresAtMs ? { expiresAtMs } : {}),
          createdAt: msgObj.createdAt,
        });
      } catch {
        // Parent room may only exist in local preview unless created by user
      }
    }
  };

  const handleCreateRoom = async (name: string, topic: string, kind: Room['kind']) => {
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-${Date.now().toString(36)}`;
    const fp = await computeKeyFingerprint(id);
    const now = new Date().toISOString();
    const newRoom: Room = {
      id,
      name: name.slice(0, 64),
      topic: topic.slice(0, 200),
      kind,
      ownerId: currentUserId,
      keyFingerprint: fp,
      disappearSeconds: 0,
      slowModeSeconds: 0,
      kindnessFilter: true,
      createdAt: now,
      updatedAt: now,
    };
    setRooms((prev) => [...prev, newRoom]);
    handleSelectRoom(id);
    if (user) {
      try {
        await setDoc(doc(db, 'rooms', id), newRoom);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `rooms/${id}`);
      }
    }
    notify('Room created', `${name} is ready with key ${fp}.`, 'accent');
  };

  const handleReact = (messageId: string, glyph: string) => {
    sendWs({ type: 'chat:reaction', roomId: activeRoom.id, messageId, glyph });
    setMessagesByRoom((prev) => ({
      ...prev,
      [activeRoom.id]: (prev[activeRoom.id] || []).map((m) => {
        if (m.id !== messageId) return m;
        const list = m.reactions?.[glyph] || [];
        const next = list.includes(currentUserId) ? list.filter((u) => u !== currentUserId) : [...list, currentUserId];
        return { ...m, reactions: { ...(m.reactions || {}), [glyph]: next } };
      }),
    }));
  };

  const handleUpdateRoomPolicy = (
    roomId: string,
    patch: Partial<Pick<Room, 'disappearSeconds' | 'slowModeSeconds' | 'kindnessFilter'>>,
  ) => {
    setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)));
    if (user) {
      void updateDoc(doc(db, 'rooms', roomId), { ...patch, updatedAt: new Date().toISOString() }).catch(() => undefined);
    }
  };

  const handleCreateEmoji = async (shortcode: string, label: string, glyph: string, accent: string) => {
    const item: CustomEmoji = {
      id: `em-${Date.now()}`,
      ownerId: currentUserId,
      shortcode,
      label,
      glyph,
      accent,
      createdAt: new Date().toISOString(),
    };
    setCustomEmojis((prev) => [...prev, item]);
    if (user) {
      try {
        await setDoc(doc(db, 'customEmojis', item.id), item);
      } catch (err) {
        console.warn('Emoji save skipped:', err);
      }
    }
    notify('Custom emoji added', `:${shortcode}: is ready to use.`, 'accent');
  };

  const handleShareFile = async (file: SharedFileItem) => {
    setSharedFiles((prev) => [file, ...prev]);
    sendWs({ type: 'file:announce', roomId: file.roomId, sizeBytes: file.sizeBytes, file: { ...file, localUrl: undefined } });
    const mb = file.sizeBytes / (1024 * 1024);
    await recordBandwidthAndLedger(mb, mb * RATE_PER_MB_USD, 'mb_earning', `File manifest: ${file.fileName}`);
    if (user) {
      try {
        const { localUrl: _omit, ...persistable } = file;
        await setDoc(doc(db, 'sharedFiles', file.id), persistable);
      } catch (err) {
        console.warn('File manifest sync skipped:', err);
      }
    }
  };

  const handleSendTip = async (toName: string, amountUsd: number) => {
    setBalanceUsdc((prev) => Math.max(0, prev - amountUsd));
    sendWs({ type: 'tip:sent', roomId: activeRoom.id, toName, amount: amountUsd });
    await handleSendMessage(`Tipped ${toName} $${amountUsd.toFixed(2)} USDC via built-in wallet.`, 'tip');
    await recordBandwidthAndLedger(0, -amountUsd, 'tip_sent', `Tip to ${toName}`);
    if (user) {
      void updateDoc(doc(db, 'users', user.uid), {
        balanceUsdc: Math.max(0, balanceUsdc - amountUsd),
        updatedAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
  };

  const handleLogModeration = async (
    roomId: string,
    action: ModerationEntry['action'],
    targetName: string,
    reason: string,
  ) => {
    const entry: ModerationEntry = {
      id: `mod-${Date.now()}`,
      roomId,
      actorId: currentUserId,
      targetName: targetName.slice(0, 80),
      action,
      reason: reason.slice(0, 240),
      createdAt: new Date().toISOString(),
    };
    setModLogs((prev) => [entry, ...prev]);
    notify('Moderation logged', `${action} recorded for ${targetName}.`, 'warn');
    if (user) {
      try {
        await setDoc(doc(db, 'rooms', roomId, 'moderation', entry.id), entry);
      } catch {
        // Ignore if room doc is local-only
      }
    }
  };

  const handleConnectFriend = async (candidate: MatchCandidate, icebreaker?: string) => {
    setConnectedIds((prev) => (prev.includes(candidate.id) ? prev : [...prev, candidate.id]));
    const now = new Date().toISOString();
    const fid = `fr-${Date.now()}`;
    if (user) {
      try {
        await setDoc(doc(db, 'friendships', fid), {
          id: fid,
          requesterId: user.uid,
          targetId: candidate.id,
          targetName: candidate.displayName.slice(0, 80),
          matchNote: (icebreaker || '').slice(0, 240),
          status: 'connected',
          createdAt: now,
          updatedAt: now,
        });
      } catch (err) {
        console.warn('Friend sync skipped:', err);
      }
    }
    notify('Friend added', `Connected with ${candidate.displayName}.`, 'accent');
  };

  const handleMessageIcebreaker = async (candidateName: string, icebreaker: string) => {
    setSection('rooms');
    handleSelectRoom('hearth');
    await handleSendMessage(`@${candidateName} — ${icebreaker}`, 'text');
  };

  const handlePublishZkProof = async (proof: ZkProofRecord) => {
    setZkProof(proof);
    if (user) {
      try {
        await setDoc(doc(db, 'verifications', user.uid), {
          uid: user.uid,
          attributeLabel: proof.attributeLabel.slice(0, 100),
          commitment: proof.commitment,
          challenge: proof.challenge,
          response: proof.response,
          createdAt: proof.createdAt,
        });
        await updateDoc(doc(db, 'publicProfiles', user.uid), {
          zkVerified: true,
          zkCommitment: proof.commitment,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('ZK proof sync skipped:', err);
      }
    }
    notify('Profile verified', 'Cryptographic commitment published without revealing your secret.', 'accent');
  };

  const handleSavePayoutSettings = async (
    method: PayoutRequest['method'],
    accountLabel: string,
    thresholdUsd: number,
  ) => {
    setPayoutMethod(method);
    setPayoutAccountLabel(accountLabel);
    setPayoutThresholdUsd(thresholdUsd);
    if (user) {
      await updateDoc(doc(db, 'users', user.uid), {
        payoutMethod: method,
        payoutAccountLabel: accountLabel.slice(0, 120),
        payoutThresholdUsd: thresholdUsd,
        updatedAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
    notify('Payout destination updated', accountLabel, 'accent');
  };

  const handleRequestPayout = async (
    amountUsd: number,
    method: PayoutRequest['method'],
    destinationLabel: string,
  ) => {
    const req: PayoutRequest = {
      id: `po-${Date.now()}`,
      ownerId: currentUserId,
      amountUsd,
      method,
      destinationLabel: destinationLabel.slice(0, 120),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    setPayouts((prev) => [req, ...prev]);
    await recordBandwidthAndLedger(0, -amountUsd, 'payout_request', `Withdrawal to ${destinationLabel}`);
    if (user) {
      try {
        await setDoc(doc(db, 'users', user.uid, 'payouts', req.id), req);
      } catch (err) {
        console.warn('Payout request sync skipped:', err);
      }
    }
    notify('Withdrawal requested', `$${amountUsd.toFixed(2)} queued as pending.`, 'accent');
  };

  const handleConnectExternalWallet = async () => {
    const eth = (window as unknown as { ethereum?: { request: (args: { method: string }) => Promise<string[]> } }).ethereum;
    if (!eth) {
      notify('No browser wallet detected', 'Using your locally derived Kith tipping address instead.', 'neutral');
      return;
    }
    try {
      const accounts = await eth.request({ method: 'eth_requestAccounts' });
      if (accounts[0]) {
        setWalletAddress(accounts[0]);
        notify('Wallet connected', accounts[0].slice(0, 12) + '…', 'accent');
      }
    } catch {
      notify('Wallet connection cancelled', 'You can continue using your built-in Kith address.', 'warn');
    }
  };

  const handleTogglePush = async () => {
    if (typeof Notification === 'undefined') {
      notify('Push alerts unavailable', 'This browser does not support desktop notifications.', 'warn');
      return;
    }
    const perm = await Notification.requestPermission();
    setPushEnabled(perm === 'granted');
    notify(
      perm === 'granted' ? 'Notifications enabled' : 'Notifications blocked',
      perm === 'granted' ? 'You will receive real-time alerts when away.' : 'Enable notifications in your browser settings anytime.',
      perm === 'granted' ? 'accent' : 'warn',
    );
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in could not complete.');
    }
  };

  // Sign-in / Welcome Gate
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: 'var(--kith-bg)', color: 'var(--kith-text-muted)' }}>
        <span className="font-display text-sm font-medium">Loading Kith…</span>
      </div>
    );
  }

  if (!user && !previewMode) {
    return (
      <div className="grid min-h-screen lg:grid-cols-2" style={{ background: 'var(--kith-bg)', color: 'var(--kith-text)' }}>
        <div className="flex flex-col justify-between p-8 md:p-14">
          <div className="font-display text-xl font-bold tracking-tight">Kith</div>
          <div className="max-w-md py-12">
            <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight md:text-5xl">
              Private rooms for making real friends.
            </h1>
            <p className="mt-5 text-base leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
              End-to-end encrypted chat, calm voice and video lounges, AI matchmaking, decentralized file sharing, poker, and creator payouts—built ultra-minimalist and dark-mode native.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                className="rounded-lg px-5 py-3 text-sm font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
              >
                Continue with Google
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode(true)}
                className="rounded-lg px-5 py-3 text-sm font-medium whitespace-nowrap transition-colors"
                style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
              >
                Use on web
              </button>
              <PWAInstallButton variant="subtle" label="Download app" />
            </div>
            {authError && (
              <p className="mt-4 text-xs" style={{ color: 'var(--kith-warn)' }}>
                {authError}
              </p>
            )}
            <div className="mt-10 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
              <span>AES-256-GCM encrypted</span>
              <span aria-hidden="true">·</span>
              <span>Free-tier synced</span>
              <span aria-hidden="true">·</span>
              <span>Zero-knowledge ready</span>
            </div>
          </div>
          <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>
            Kith · Built for warmth, privacy, and fair creator economics
          </div>
        </div>

        <div className="relative hidden overflow-hidden lg:block" style={{ background: 'var(--kith-surface)' }}>
          <img
            src={HERO_LOUNGE_IMAGE}
            alt="Calm evening architectural lounge seen through soft frosted glass"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0d10]/85 via-transparent to-[#0b0d10]/20" />
          <div className="absolute bottom-12 left-12 right-12 max-w-md text-white">
            <p className="font-display text-lg font-medium leading-snug">
              “A quiet corner of the internet where conversations aren’t sold, everyone starts on equal footing, and every megabyte supports the people running it.”
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden md:flex-row" style={{ background: 'var(--kith-bg)', color: 'var(--kith-text)' }}>
      {/* Mobile top bar */}
      <header
        className="flex h-14 shrink-0 items-center justify-between border-b px-4 md:hidden"
        style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
      >
        <span className="font-display text-lg font-bold tracking-tight">Kith</span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="flex h-9 w-9 items-center justify-center rounded-lg"
          style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden'
        } w-60 shrink-0 flex-col border-r md:static md:flex`}
        style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <span className="font-display text-xl font-bold tracking-tight">Kith</span>
          {mobileMenuOpen && (
            <button type="button" onClick={() => setMobileMenuOpen(false)} className="md:hidden" aria-label="Close menu">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex flex-1 flex-col gap-1 px-3 py-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSection(id);
                  setMobileMenuOpen(false);
                }}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors"
                style={{
                  background: active ? 'var(--kith-surface-elevated)' : 'transparent',
                  color: active ? 'var(--kith-text)' : 'var(--kith-text-secondary)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" style={{ color: active ? 'var(--kith-accent)' : 'var(--kith-text-muted)' }} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom install, metered summary & account */}
        <div className="border-t p-4" style={{ borderColor: 'var(--kith-border-subtle)' }}>
          <div className="mb-3">
            <PWAInstallButton variant="sidebar" label="Download app" />
          </div>
          <div className="mb-3 flex items-center justify-between font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
            <span>{totalMbTransferred.toFixed(3)} MB</span>
            <span style={{ color: 'var(--kith-accent)' }}>${earningsUsd.toFixed(4)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">{currentUserName}</div>
              <div className="truncate text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                {user ? 'Synced · Google' : 'Local preview'}
              </div>
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text-secondary)' }}
                title="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                className="rounded-md px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main viewport */}
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {section === 'rooms' && (
          <RoomsView
            rooms={rooms}
            activeRoom={activeRoom}
            onSelectRoom={handleSelectRoom}
            onCreateRoom={handleCreateRoom}
            messages={messagesByRoom[activeRoom.id] || []}
            onSendMessage={handleSendMessage}
            onReact={handleReact}
            onUpdateRoomPolicy={handleUpdateRoomPolicy}
            members={members}
            customEmojis={customEmojis}
            onCreateEmoji={handleCreateEmoji}
            onShareFile={handleShareFile}
            onSendTip={handleSendTip}
            onLogModeration={(action, target, reason) => handleLogModeration(activeRoom.id, action, target, reason)}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            onVoiceSignal={sendWs}
            incomingSignal={incomingSignal}
            onNotify={notify}
          />
        )}

        {section === 'match' && (
          <MatchView
            isSignedIn={Boolean(user)}
            onSignIn={handleGoogleSignIn}
            currentUserName={currentUserName}
            userBio={userBio}
            userInterests={userInterests}
            userLookingFor={userLookingFor}
            onUpdateProfile={async (bio, interests, lookingFor) => {
              setUserBio(bio);
              setUserInterests(interests);
              setUserLookingFor(lookingFor);
              if (user) {
                await updateDoc(doc(db, 'publicProfiles', user.uid), {
                  bio: bio.slice(0, 400),
                  lookingFor,
                  updatedAt: new Date().toISOString(),
                }).catch(() => undefined);
              }
            }}
            candidates={candidates}
            loadingDirectory={loadingDirectory}
            onRefreshDirectory={async () => {
              if (!user) return;
              setLoadingDirectory(true);
              try {
                const snap = await getDocs(query(collection(db, 'publicProfiles'), limit(50)));
                setCandidates(
                  snap.docs
                    .filter((d) => d.id !== user.uid)
                    .map((d) => {
                      const data = d.data();
                      return {
                        id: d.id,
                        displayName: String(data.displayName || 'Member'),
                        handle: String(data.handle || 'member'),
                        bio: String(data.bio || ''),
                        interests: Array.isArray(data.interests) ? data.interests : [],
                        lookingFor: (data.lookingFor || 'friends') as MatchCandidate['lookingFor'],
                        avatarUrl: String(data.avatarUrl || ''),
                        zkVerified: Boolean(data.zkVerified),
                      };
                    }),
                );
              } finally {
                setLoadingDirectory(false);
              }
            }}
            connectedIds={connectedIds}
            onConnect={handleConnectFriend}
            onMessageIcebreaker={handleMessageIcebreaker}
          />
        )}

        {section === 'games' && (
          <GamesView
            poker={poker}
            trivia={trivia}
            clientId={clientId}
            currentUserName={currentUserName}
            onGameEvent={sendWs}
          />
        )}

        {section === 'files' && (
          <FilesView
            files={sharedFiles}
            onShareFile={handleShareFile}
            activeRoomId={activeRoom.id}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            ratePerMbUsd={RATE_PER_MB_USD}
          />
        )}

        {section === 'wallet' && (
          <WalletView
            userEmail={user?.email || ''}
            walletAddress={walletAddress}
            balanceUsdc={balanceUsdc}
            totalMbTransferred={totalMbTransferred}
            earningsUsd={earningsUsd}
            ratePerMbUsd={RATE_PER_MB_USD}
            ledger={ledger}
            payouts={payouts}
            payoutMethod={payoutMethod}
            payoutAccountLabel={payoutAccountLabel}
            payoutThresholdUsd={payoutThresholdUsd}
            onSavePayoutSettings={handleSavePayoutSettings}
            onRequestPayout={handleRequestPayout}
            onQuickTipSelfDemo={async () => undefined}
            onConnectExternalWallet={handleConnectExternalWallet}
          />
        )}

        {section === 'verify' && (
          <VerifyView
            theme={theme}
            onChangeTheme={(nextTheme) => {
              setTheme(nextTheme);
              if (user) {
                void updateDoc(doc(db, 'publicProfiles', user.uid), {
                  themePreference: nextTheme,
                  updatedAt: new Date().toISOString(),
                }).catch(() => undefined);
              }
            }}
            existingProof={zkProof}
            onPublishProof={handlePublishZkProof}
            pushEnabled={pushEnabled}
            onTogglePush={handleTogglePush}
          />
        )}

        {section === 'moderation' && (
          <ModerationView
            rooms={rooms}
            onUpdateRoomPolicy={handleUpdateRoomPolicy}
            logs={modLogs}
            onLogAction={handleLogModeration}
          />
        )}
      </main>

      {/* Live notification toasts */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto max-w-xs rounded-lg px-4 py-3 text-xs shadow-lg"
              style={{
                background: 'var(--kith-surface-elevated)',
                border: `1px solid ${
                  t.tone === 'accent'
                    ? 'var(--kith-accent)'
                    : t.tone === 'warn'
                      ? 'var(--kith-warn)'
                      : 'var(--kith-border)'
                }`,
                color: 'var(--kith-text)',
              }}
            >
              <div className="font-semibold">{t.title}</div>
              <div className="mt-0.5" style={{ color: 'var(--kith-text-secondary)' }}>
                {t.body}
              </div>
            </div>
          ))}
        </div>
      )}
      {/* Offline awareness indicator */}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KithWorkspace />
    </ErrorBoundary>
  );
}
