"use client";

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { auth, db } from '@/lib/firebase';
import { joinRoom } from '@/lib/game';
import { collection, doc, onSnapshot, query, updateDoc, writeBatch, serverTimestamp, getDocs, where } from 'firebase/firestore';
import { Loader2, Users, Crown, Check, LogOut, Info, Shield, EyeOff, Moon, Sun, Skull, Send } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Image from 'next/image';

// Types
import { RoomStatus } from '@/lib/game';

interface PlayerPublic {
  userId: string;
  name: string;
  isAlive: boolean;
  vote: string | null;
  isReady: boolean;
  avatar?: string;
}

interface RoomData {
  name: string;
  maxPlayers: number;
  adminId: string;
  status: RoomStatus;
  dayCount: number;
  winner: string | null;
  story: string[];
}

export default function RoomPage() {
  const { roomId } = useParams() as { roomId: string };
  const [room, setRoom] = useState<RoomData | null>(null);
  const [players, setPlayers] = useState<PlayerPublic[]>([]);
  const [myRole, setMyRole] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeChannel, setActiveChannel] = useState<'general' | 'mafia'>('general');
  const [chatInput, setChatInput] = useState('');
  const [mafiaRoles, setMafiaRoles] = useState<any[]>([]);
  const previousMafiaTargets = useRef<Record<string, string | null>>({});
  const [showNightOverlay, setShowNightOverlay] = useState(false);
  const [mafiaAuthenticated, setMafiaAuthenticated] = useState(false);
  const router = useRouter();

  const user = auth.currentUser;

  useEffect(() => {
    if (!user) {
      router.push('/');
      return;
    }

    joinRoom(roomId, user.displayName || 'Player').catch(e => console.error(e));

    const unsubRoom = onSnapshot(doc(db, 'rooms', roomId), (docSnap) => {
      if (docSnap.exists()) {
        setRoom(docSnap.data() as RoomData);
      } else {
        setError("Room not found or you don't have access.");
      }
      setLoading(false);
    }, (err) => {
      console.error(err);
      setError("Waiting for access...");
      setLoading(false);
    });

    const unsubPlayers = onSnapshot(query(collection(db, 'rooms', roomId, 'players')), (snap) => {
      const p = snap.docs.map(d => d.data() as PlayerPublic);
      setPlayers(p);
    }, (err) => console.error("unsubPlayers error:", err));

    const unsubRole = onSnapshot(doc(db, 'rooms', roomId, 'roles', user.uid), (docSnap) => {
      if (docSnap.exists()) {
        setMyRole(docSnap.data());
      } else {
        setMyRole(null);
      }
    }, (err) => console.error("unsubRole error:", err));

    return () => {
      unsubRoom();
      unsubPlayers();
      unsubRole();
    };
  }, [roomId, user, router]);

  useEffect(() => {
      if (myRole?.role === 'mafia' || room?.adminId === user?.uid) {
          const q = query(collection(db, 'rooms', roomId, 'roles'), where('role', '==', 'mafia'));
          const unsub = onSnapshot(q, (snap) => {
              const newRoles = snap.docs.map(d => d.data());
              
              if (myRole?.role === 'mafia' && room?.status === 'night') {
                  let shouldPlaySound = false;
                  newRoles.forEach(r => {
                      const prevTarget = previousMafiaTargets.current[r.userId];
                      if (r.actionTarget && r.actionTarget !== prevTarget) {
                          shouldPlaySound = true;
                      }
                      previousMafiaTargets.current[r.userId] = r.actionTarget;
                  });
                  
                  if (shouldPlaySound) {
                      try {
                          const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
                          if (AudioContext) {
                              const ctx = new AudioContext();
                              const osc = ctx.createOscillator();
                              const gain = ctx.createGain();
                              osc.connect(gain);
                              gain.connect(ctx.destination);
                              osc.type = 'sine';
                              osc.frequency.setValueAtTime(600, ctx.currentTime);
                              osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.1);
                              gain.gain.setValueAtTime(0, ctx.currentTime);
                              gain.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.05); // low volume
                              gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.15);
                              osc.start(ctx.currentTime);
                              osc.stop(ctx.currentTime + 0.15);
                          }
                      } catch(e) {
                          // ignore
                      }
                  }
              }

              setMafiaRoles(newRoles);
          }, (err) => console.error("mafia roles unsub error:", err));
          return unsub;
      }
  }, [myRole?.role, roomId, user, room?.adminId, room?.status]);

  useEffect(() => {
    if (room?.status === 'night') {
        setShowNightOverlay(true);
        const t = setTimeout(() => setShowNightOverlay(false), 3500);
        return () => clearTimeout(t);
    }
  }, [room?.status]);

  const toggleReady = async () => {
    if (!user) return;
    const p = players.find(p => p.userId === user.uid);
    if (p) {
      await updateDoc(doc(db, 'rooms', roomId, 'players', user.uid), {
        isReady: !p.isReady
      });
    }
  };

  const handleStartGame = async () => {
    if (!room || !user || room.adminId !== user.uid) return;
    
    const playerIds = players.map(p => p.userId);
    
    let coordinatorId = user.uid;
    // fallback if admin somehow not in players list
    if (!playerIds.includes(coordinatorId)) {
        coordinatorId = playerIds[0];
    }
    const otherPlayers = playerIds.filter(id => id !== coordinatorId);

    let roles = ['mafia'];
    if (otherPlayers.length >= 3) roles.push('doctor');
    if (otherPlayers.length >= 4) roles.push('detective');
    while (roles.length < otherPlayers.length) {
      roles.push('villager');
    }
    roles.sort(() => Math.random() - 0.5);

    const batch = writeBatch(db);
    playerIds.forEach((pid) => {
      const roleRef = doc(db, 'rooms', roomId, 'roles', pid);
      if (pid === coordinatorId) {
          batch.set(roleRef, {
            userId: pid,
            role: 'coordinator',
            actionTarget: null,
            nightResult: null
          });
      } else {
          const expectedRole = roles.pop()!;
          batch.set(roleRef, {
            userId: pid,
            role: expectedRole,
            actionTarget: null,
            nightResult: null
          });
      }
      const playerRef = doc(db, 'rooms', roomId, 'players', pid);
      batch.update(playerRef, {
        isAlive: true,
        vote: null,
        isReady: false
      });
    });

    const roomRef = doc(db, 'rooms', roomId);
    batch.update(roomRef, {
      status: 'night',
      dayCount: 1,
      winner: null,
      story: ['The game begins. A coordinator has been assigned. It is night time.'],
      updatedAt: serverTimestamp()
    });

    await batch.commit();
  };

  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);

  const handleAction = async () => {
      if(!user || !selectedTarget) return;
      if (room?.status === 'night') {
          await updateDoc(doc(db, 'rooms', roomId, 'roles', user.uid), {
              actionTarget: selectedTarget
          });
      } else if (room?.status === 'day') {
          await updateDoc(doc(db, 'rooms', roomId, 'players', user.uid), {
              vote: selectedTarget
          });
      }
      setSelectedTarget(null);
  };

  const handleActionTarget = async (targetId: string) => {
      if(!user) return;
      if (room?.status === 'night' && myRole?.role === 'mafia') {
          await updateDoc(doc(db, 'rooms', roomId, 'roles', user.uid), {
              actionTarget: targetId
          });
      }
  };

  const processNight = async () => {
      if (!user || room?.adminId !== user.uid) return;
      
      const rolesSnap = await getDocs(collection(db, 'rooms', roomId, 'roles'));
      const activeRoles = rolesSnap.docs.map(d => d.data());

      let killedByMafia: string | null = null;
      let savedByDoctor: string | null = null;
      
      const batch = writeBatch(db);
      
      const mafiaVotes: Record<string, number> = {};

      for (let r of activeRoles) {
          if (r.role === 'mafia' && r.actionTarget) mafiaVotes[r.actionTarget] = (mafiaVotes[r.actionTarget] || 0) + 1;
          if (r.role === 'doctor' && r.actionTarget) savedByDoctor = r.actionTarget;
      }
      
      let topMafiaVotes = 0;
      let mafiaKillCandidates: string[] = [];
      const activeMafiaCount = activeRoles.filter(r => r.role === 'mafia').length;

      for (const [target, count] of Object.entries(mafiaVotes)) {
          if (count > topMafiaVotes) {
              topMafiaVotes = count;
              mafiaKillCandidates = [target];
          } else if (count === topMafiaVotes) {
              mafiaKillCandidates.push(target);
          }
      }
      
      if (topMafiaVotes === activeMafiaCount && activeMafiaCount > 0) {
          killedByMafia = mafiaKillCandidates[0];
      }

      let storyMsg = "☀️ Dawn breaks.";
      
      if (killedByMafia && killedByMafia !== savedByDoctor) {
          const p = players.find(x => x.userId === killedByMafia);
          storyMsg += ` ${p?.name} was found dead.`;
          batch.update(doc(db, 'rooms', roomId, 'players', killedByMafia), { isAlive: false });
      } else if (killedByMafia && killedByMafia === savedByDoctor) {
          storyMsg += " The town was quiet during the night.";
      } else {
          storyMsg += " It was a peaceful night.";
      }

      for (let r of activeRoles) {
         if (r.role === 'detective' && r.actionTarget) {
            const targetRole = activeRoles.find(x => x.userId === r.actionTarget)?.role;
            const isMafia = targetRole === 'mafia';
            batch.update(doc(db, 'rooms', roomId, 'roles', r.userId), { 
                nightResult: isMafia ? 'mafia' : 'not mafia',
                actionTarget: null 
            });
         } else {
            batch.update(doc(db, 'rooms', roomId, 'roles', r.userId), { 
                actionTarget: null, 
                nightResult: null 
            });
         }
      }

      for(let p of players) {
          batch.update(doc(db, 'rooms', roomId, 'players', p.userId), { vote: null, isReady: false });
      }

      const newStory = [...(room?.story || []), storyMsg].slice(-20);
      
      batch.update(doc(db, 'rooms', roomId), {
          status: 'day',
          story: newStory,
          updatedAt: serverTimestamp()
      });

      await batch.commit();
      checkWinCondition();
  };

  const processDay = async () => {
    if (!user || room?.adminId !== user.uid) return;

    const votes: Record<string, number> = {};
    for (let p of players) {
        if (p.isAlive && p.vote) {
            votes[p.vote] = (votes[p.vote] || 0) + 1;
        }
    }
    
    let highestVoteCount = 0;
    let lynchedId: string | null = null;
    let tie = false;

    for (const [votedFor, count] of Object.entries(votes)) {
        if (count > highestVoteCount) {
            highestVoteCount = count;
            lynchedId = votedFor;
            tie = false;
        } else if (count === highestVoteCount) {
            tie = true;
        }
    }

    const batch = writeBatch(db);
    let storyMsg = "The town went to sleep.";
    
    if (lynchedId && !tie) {
        const p = players.find(x => x.userId === lynchedId);
        storyMsg = `The town voted to execute ${p?.name}.`;
        batch.update(doc(db, 'rooms', roomId, 'players', lynchedId), { isAlive: false });
    } else {
        storyMsg = "The town could not decide who to vote out.";
    }

    for(let p of players) {
        batch.update(doc(db, 'rooms', roomId, 'players', p.userId), { vote: null, isReady: false });
    }

    const newStory = [...(room?.story || []), storyMsg].slice(-20);
    
    batch.update(doc(db, 'rooms', roomId), {
        status: 'night',
        dayCount: (room?.dayCount || 0) + 1,
        story: newStory,
        updatedAt: serverTimestamp()
    });

    await batch.commit();
    checkWinCondition();
  };

  const checkWinCondition = async () => {
    if (!room || !user || room.adminId !== user.uid) return;
    const rolesSnap = await getDocs(collection(db, 'rooms', roomId, 'roles'));
    const allRoles = rolesSnap.docs.map(d => d.data());
    const alivePlayers = players.filter(p => p.isAlive);
    
    let aliveMafia = 0;
    let aliveTown = 0;
    
    for (let p of alivePlayers) {
        const roleStr = allRoles.find(r => r.userId === p.userId)?.role;
        if (roleStr === 'mafia') aliveMafia++;
        else if (roleStr && roleStr !== 'coordinator') aliveTown++;
    }

    let winner = null;
    if (aliveMafia === 0) winner = 'villagers';
    else if (aliveMafia >= aliveTown) winner = 'mafia';

    if (winner) {
        await updateDoc(doc(db, 'rooms', roomId), {
            status: 'finished',
            winner,
            updatedAt: serverTimestamp()
        });
    }
  };


  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#080808] flex items-center justify-center text-neutral-100">
        <Loader2 className="w-8 h-8 animate-spin text-red-600" />
      </div>
    );
  }

  if (error && !room) {
     return <div className="min-h-screen bg-[#080808] flex font-mono uppercase items-center justify-center text-red-500 p-4 text-center">{error}</div>;
  }

  const isAdmin = room?.adminId === user.uid;
  const myPlayer = players.find(p => p.userId === user.uid);
  const isAlive = myPlayer?.isAlive;

  const showLobby = !room || room.status === 'waiting';

  return (
    <div className="h-[100dvh] bg-[#080808] text-neutral-100 flex flex-col font-sans overflow-hidden select-none">
        {/* Header */}
        <div className="h-16 bg-[#1a0505] border-b border-red-900/40 flex items-center justify-between px-4 md:px-8 shrink-0 z-20">
            <div className="flex items-center gap-6">
                <span className="text-2xl md:text-3xl font-black tracking-tighter text-red-600 uppercase italic">MAFIA</span>
                <div className="hidden md:block h-6 w-px bg-red-900/50"></div>
                <div className="hidden md:flex flex-col">
                    <span className="text-[10px] uppercase tracking-[0.2em] text-red-500 font-bold leading-none">Session Server</span>
                    <span className="text-xs font-mono text-neutral-400">{roomId}</span>
                </div>
            </div>
            <div className="flex items-center gap-4 md:gap-16">
                {room?.status !== 'waiting' && room?.status !== 'finished' && (
                    <div className="text-center">
                        <div className="text-[10px] uppercase tracking-[0.3em] text-neutral-500 font-bold mb-1">Game Phase</div>
                        <div className="text-sm md:text-xl font-black tracking-tight text-white uppercase">
                           {room.status === 'night' ? `NIGHT ${room.dayCount}` : `DAY ${room.dayCount}`}
                        </div>
                    </div>
                )}
                {isAdmin && (
                    <div className="text-center hidden sm:block">
                        <div className="text-[10px] uppercase tracking-[0.3em] text-neutral-500 font-bold mb-1">Host Status</div>
                        <div className="text-sm border border-neutral-700 bg-neutral-800 text-neutral-300 px-2 rounded uppercase font-bold tracking-widest mt-1">
                            ADMIN
                        </div>
                    </div>
                )}
            </div>
            <div className="flex items-center gap-4">
                <div className="text-right hidden sm:block">
                    <div className="text-[10px] font-bold text-neutral-400 uppercase">{user.displayName}</div>
                    <div className="text-[9px] text-green-500 font-bold uppercase tracking-widest">{isAlive ? 'Alive' : 'Dead'}</div>
                </div>
                <button title="Leave" onClick={() => router.push('/')} className="w-10 h-10 rounded bg-red-600/10 border border-red-900/50 flex items-center justify-center font-black text-red-500 hover:bg-red-600 hover:text-white transition-colors">
                    {user.displayName?.charAt(0) || '?'}
                </button>
            </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex overflow-hidden relative">
            {showLobby ? (
                // Lobby UI
                <div className="flex-1 flex flex-col items-center justify-center p-6 relative z-10 w-full h-full">
                   <div className="absolute inset-0 opacity-5 pointer-events-none flex items-center justify-center z-0">
                      <h2 className="text-[18rem] font-black tracking-tighter">LOBBY</h2>
                   </div>
                   <div className="w-full max-w-lg bg-[#0c0c0c] border border-neutral-900 p-8 flex flex-col rounded shadow-2xl z-10 relative">
                       <div className="text-center mb-8">
                           <div className="text-[10px] font-black text-red-500 uppercase tracking-[0.4em] mb-3">Room Code</div>
                           <h2 className="text-5xl font-mono text-white tracking-widest mb-2">{roomId}</h2>
                       </div>
                       
                       <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4 flex items-center justify-between">
                           <span><span className="inline-block w-1.5 h-1.5 rounded-full bg-red-600 mr-2"></span> Players</span>
                           <span className="px-2 py-0.5 rounded bg-neutral-800 text-[10px] font-mono text-neutral-300">{players.length} / {room.maxPlayers || 12}</span>
                       </h3>
                       <div className="space-y-2 mb-8 max-h-64 overflow-y-auto w-full">
                           {players.map(p => (
                               <div key={p.userId} className="flex items-center gap-3 p-3 bg-neutral-900 border border-neutral-800 rounded">
                                   <div className="relative w-8 h-8 rounded-full overflow-hidden shrink-0 bg-neutral-800">
                                       {p.avatar ? (
                                           <Image src={p.avatar} alt={p.name} fill referrerPolicy="no-referrer" className="object-cover" />
                                       ) : (
                                           <div className="w-full h-full flex items-center justify-center text-[10px] font-black text-neutral-500">{p.name.charAt(0)}</div>
                                       )}
                                   </div>
                                   <div className={`w-1.5 h-1.5 rounded-full ${p.isReady ? 'bg-green-500' : 'bg-yellow-500'}`}></div>
                                   <span className="flex-1 font-bold text-sm text-neutral-200 uppercase tracking-tight">{p.name}</span>
                                   {p.userId === user.uid && <span className="text-[9px] bg-red-600 text-white px-1.5 py-0.5 rounded font-black">YOU</span>}
                                   {p.isReady && <Check className="w-4 h-4 text-green-500" />}
                               </div>
                           ))}
                       </div>

                       <div className="flex flex-col sm:flex-row gap-4">
                           <button 
                               onClick={toggleReady}
                               className={`flex-1 py-4 font-black uppercase tracking-[0.2em] text-xs rounded transition-transform ${myPlayer?.isReady ? 'bg-neutral-800 text-neutral-400' : 'bg-white text-black hover:scale-[1.02] shadow-xl'}`}
                           >
                               {myPlayer?.isReady ? 'WAITING' : 'READY UP'}
                           </button>
                           {isAdmin && (
                               <button 
                                   onClick={handleStartGame}
                                   disabled={players.length < 3}
                                   className="flex-1 py-4 bg-red-600 text-white font-black uppercase tracking-[0.2em] text-xs rounded shadow-lg shadow-red-900/40 hover:scale-[1.02] active:scale-[0.98] transition-transform disabled:opacity-50 disabled:scale-100"
                               >
                                   START HIT
                               </button>
                           )}
                       </div>
                   </div>
                </div>
            ) : (
                // In-Game UI
                <div className="flex-1 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden w-full h-full relative z-10">
                    {/* Left Sidebar: Players List */}
                    <div className="w-full md:w-72 border-b md:border-b-0 md:border-r border-neutral-900 bg-[#0c0c0c] flex flex-col shrink-0 order-2 md:order-1 min-h-[300px] md:min-h-0">
                        <div className="p-5 border-b border-neutral-900 flex justify-between items-center">
                            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-500">Living Residents</span>
                            <span className="px-2 py-0.5 rounded bg-neutral-800 text-[10px] font-mono text-neutral-300">
                                {players.filter(p => p.isAlive).length}/{players.length}
                            </span>
                        </div>
                        <div className="flex-1 p-2 space-y-1 overflow-y-auto">
                            {players.map(p => (
                                <div key={p.userId} className={`flex items-center gap-3 p-3 rounded group ${!p.isAlive ? 'opacity-30 grayscale' : myPlayer?.userId === p.userId ? 'bg-red-900/10 border border-red-900/30' : 'hover:bg-neutral-800/30 border border-transparent'}`}>
                                    <div className="relative w-8 h-8 rounded-full overflow-hidden shrink-0 bg-neutral-800 border border-neutral-700">
                                        {p.avatar ? (
                                             <Image src={p.avatar} alt={p.name} fill referrerPolicy="no-referrer" className="object-cover" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-[10px] font-black text-neutral-500">{p.name.charAt(0)}</div>
                                        )}
                                    </div>
                                    <span className={`flex-1 text-sm font-medium ${!p.isAlive ? 'line-through' : myPlayer?.userId === p.userId ? 'font-bold text-neutral-200 uppercase tracking-tight' : 'text-neutral-400'}`}>
                                        {p.name}
                                    </span>
                                    {room.adminId === p.userId && <Crown className="w-3 h-3 text-yellow-500" title="Coordinator" />}
                                    {myPlayer?.userId === p.userId && <span className="text-[9px] bg-red-600 text-white px-1.5 py-0.5 rounded font-black">YOU</span>}
                                    {!p.isAlive && <span className="text-[10px] font-black text-red-600">DEAD</span>}
                                    {p.vote && p.isAlive && room.status === 'day' && <span className="w-2 h-2 rounded-full bg-neutral-500" title="Voted" />}
                                </div>
                            ))}
                        </div>
                        <div className="p-4 bg-red-950/10 border-t border-red-900/20">
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-[10px] font-bold text-red-400 uppercase tracking-widest">Sys Log</span>
                                <span className="text-[9px] text-neutral-600">Sync</span>
                            </div>
                            <div className="text-[11px] text-red-200/50 italic leading-snug">
                                Only you can see your personal identity. Trust no one.
                            </div>
                        </div>
                    </div>

                        {/* Middle Column: Story / Chat */}
                    <div className="flex-1 flex flex-col relative z-0 bg-[#0c0c0c] order-3 md:order-2 min-h-[500px] md:min-h-0">
                        {room.status !== 'waiting' && <div className="absolute inset-0 opacity-5 pointer-events-none flex items-center justify-center">
                            <h2 className="text-[8rem] md:text-[18rem] font-black tracking-tighter uppercase">{room.status === 'night' ? 'NOIR' : 'DAY'}</h2>
                        </div>}

                        <AnimatePresence>
                            {showNightOverlay && (
                                <motion.div 
                                    initial={{ opacity: 0 }} 
                                    animate={{ opacity: 1 }} 
                                    exit={{ opacity: 0 }} 
                                    className="absolute inset-0 z-50 bg-black/95 flex flex-col items-center justify-center pointer-events-none"
                                >
                                    <Moon className="w-24 h-24 text-red-600 mb-6 animate-pulse" />
                                    <h1 className="text-4xl md:text-6xl font-black text-red-600 tracking-widest uppercase text-center px-4">Night Has Fallen...</h1>
                                    <p className="text-red-900/50 font-bold tracking-widest mt-4 uppercase">The Family Is Awake</p>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Top Story Section */}
                        <div className="flex-1 p-6 flex flex-col gap-6 overflow-y-auto z-10 w-full relative border-b border-neutral-900">
                            <div className="max-w-2xl w-full mx-auto space-y-4">
                                {room?.story.map((st, i) => (
                                    <div key={i} className="flex gap-4 items-start pb-4 border-b border-neutral-900/50">
                                        <div className="w-8 h-8 rounded bg-neutral-800 shrink-0 flex items-center justify-center text-[10px] font-black text-white">SYS</div>
                                        <div className="pt-2">
                                            <p className="text-xs text-neutral-300 leading-relaxed uppercase tracking-wide">{st}</p>
                                        </div>
                                    </div>
                                ))}
                                {room.status === 'finished' && (
                                    <div className="flex gap-4 items-start pb-4">
                                        <div className="w-8 h-8 rounded bg-red-600 shrink-0 flex items-center justify-center text-[10px] font-black text-white">END</div>
                                        <div className="bg-red-600/10 backdrop-blur-sm p-4 rounded-xl border border-red-600/20 w-full">
                                            <p className="text-xs text-red-100 font-bold uppercase tracking-widest">
                                                GAME OVER. WINNER: {room.winner === 'mafia' ? 'THE MAFIA' : 'THE TOWN'}
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Chat & Mafia Panel Section */}
                        {room.status !== 'waiting' && myRole?.role && (
                            <div className="bg-[#0c0c0c] z-10 flex flex-col shrink-0 min-h-[200px]">
                                <div className="flex px-4 pt-4 gap-2">
                                    <button 
                                        onClick={() => setActiveChannel('general')}
                                        className={`px-6 py-2 text-[10px] font-bold uppercase tracking-widest rounded-t transition-colors border-t border-x ${activeChannel === 'general' ? 'bg-[#151515] text-white border-neutral-800' : 'bg-[#0c0c0c] text-neutral-600 hover:text-neutral-300 border-transparent'}`}
                                    >
                                        Town Square
                                    </button>
                                    <button 
                                        onClick={() => setActiveChannel('mafia')}
                                        className={`px-6 py-2 text-[10px] font-bold uppercase tracking-widest rounded-t transition-colors border-t border-x ${activeChannel === 'mafia' ? 'bg-red-950/20 text-red-400 border-red-900/30' : 'bg-[#0c0c0c] text-neutral-600 hover:text-red-900 border-transparent'}`}
                                    >
                                        The Family {myRole?.role !== 'mafia' && '🔒'}
                                    </button>
                                </div>

                                <div className={`flex flex-col flex-1 border-t ${activeChannel === 'mafia' ? 'bg-red-950/10 border-red-900/30' : 'bg-[#151515] border-neutral-800'}`}>
                                    {activeChannel === 'mafia' && myRole?.role !== 'mafia' && (
                                        <div className="flex-1 flex items-center justify-center h-full p-12">
                                            <div className="text-center space-y-4">
                                                <Shield className="w-12 h-12 text-neutral-800 mx-auto" />
                                                <p className="text-xs text-neutral-600 uppercase tracking-widest font-bold">🔒 This channel is for Mafia only</p>
                                            </div>
                                        </div>
                                    )}

                                    {activeChannel === 'mafia' && myRole?.role === 'mafia' && !mafiaAuthenticated && (
                                        <div className="flex-1 flex items-center justify-center flex-col gap-6 p-12">
                                           <Shield className="w-12 h-12 text-red-600" />
                                           <p className="text-[10px] uppercase tracking-widest font-bold text-neutral-500">Authentication Required</p>
                                           <button onClick={() => setMafiaAuthenticated(true)} className="px-8 py-3 bg-red-900/20 text-red-500 border border-red-900 rounded font-black uppercase text-xs hover:bg-red-600 hover:text-white transition-colors">
                                              Verify Identity: {myPlayer?.name}
                                           </button>
                                        </div>
                                    )}

                                    {activeChannel === 'mafia' && myRole?.role === 'mafia' && mafiaAuthenticated && (
                                        <div className="flex flex-col flex-1 shrink-0">
                                            <div className="p-4 border-b border-red-900/30 flex items-center justify-between">
                                                <div>
                                                    <h4 className="text-[10px] font-bold text-red-500 uppercase tracking-widest mb-1 flex items-center gap-2">
                                                        <Shield className="w-3 h-3" />
                                                        Active Members
                                                    </h4>
                                                    <div className="flex gap-2 text-xs text-red-300 font-bold">
                                                        {mafiaRoles.map(m => players.find(p => p.userId === m.userId)?.name).join(' • ')}
                                                    </div>
                                                </div>
                                            </div>
                                            
                                            {room.status === 'night' && isAlive && (
                                                <div className="p-6 bg-red-950/20">
                                                    <h4 className="text-[10px] font-bold text-red-500 uppercase tracking-widest mb-4 flex items-center gap-2">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse"></span>
                                                        Choose a Victim
                                                    </h4>
                                                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {players.filter(p => p.isAlive && mafiaRoles.every(m => m.userId !== p.userId) && p.userId !== room?.adminId).map(p => {
                                                            const votes = mafiaRoles.filter(m => m.actionTarget === p.userId).length;
                                                            return (
                                                               <button 
                                                                   key={p.userId} 
                                                                   onClick={() => handleActionTarget(p.userId)}
                                                                   className={`p-3 rounded text-[11px] font-bold uppercase border flex justify-between items-center transition-colors ${myRole.actionTarget === p.userId ? 'bg-red-600 border-red-500 text-white shadow-[0_0_15px_rgba(220,38,38,0.3)]' : 'bg-neutral-900/80 border-neutral-800 text-neutral-400 hover:border-red-500/50 hover:bg-neutral-800'}`}
                                                               >
                                                                   <span className="truncate mr-2">{p.name}</span>
                                                                   {votes > 0 && <span className="bg-red-900/80 text-red-100 px-2 py-0.5 rounded text-[10px] shrink-0 font-mono ring-1 ring-red-500/50">{votes}</span>}
                                                               </button>
                                                            );
                                                        })}
                                                    </div>

                                                    {(() => {
                                                        const activeMafiaGroup = mafiaRoles.filter(m => players.find(p => p.userId === m.userId && p.isAlive));
                                                        const firstTarget = activeMafiaGroup[0]?.actionTarget;
                                                        const isUnanimous = firstTarget && activeMafiaGroup.every(m => m.actionTarget === firstTarget);
                                                        const victimName = firstTarget ? players.find(p => p.userId === firstTarget)?.name : null;
                                                        const isReady = myPlayer?.isReady;
                                                        const allMafiaReady = activeMafiaGroup.length > 0 && activeMafiaGroup.every(m => players.find(p => p.userId === m.userId)?.isReady);

                                                        return (
                                                            <div className="mt-6 border-t border-red-900/30 pt-6">
                                                                <button
                                                                    disabled={!isUnanimous || isReady}
                                                                    onClick={async () => {
                                                                        if (!user) return;
                                                                        await updateDoc(doc(db, 'rooms', roomId, 'players', user.uid), { isReady: true });
                                                                    }}
                                                                    className={`w-full py-4 text-xs font-black uppercase tracking-widest rounded transition-colors ${
                                                                        allMafiaReady ? 'bg-red-950 text-red-500 border border-red-900/50' :
                                                                        isUnanimous && !isReady ? 'bg-red-600 hover:bg-red-500 text-white shadow-[0_0_20px_rgba(220,38,38,0.4)]' : 
                                                                        isReady ? 'bg-red-900/50 text-red-300' : 'bg-neutral-900 border border-neutral-800 text-neutral-600 cursor-not-allowed'
                                                                    }`}
                                                                >
                                                                    {allMafiaReady ? `Target Eliminated: ${victimName}` :
                                                                     isReady ? 'Waiting for Partners to Confirm...' : 
                                                                     isUnanimous ? `Confirm Eliminate ${victimName}` : 'Select Unanimous Target To Eliminate'}
                                                                </button>
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Mock Chat Input */}
                                    {((activeChannel === 'general') || (activeChannel === 'mafia' && myRole?.role === 'mafia' && mafiaAuthenticated)) && (
                                        <div className="p-4 bg-black/20 mt-auto">
                                            <form 
                                                className="flex gap-2 max-w-4xl mx-auto w-full relative"
                                                onSubmit={(e) => {
                                                    e.preventDefault();
                                                    if (chatInput.trim()) {
                                                        // Just simulating JS submission, not writing to DB per request
                                                        setChatInput('');
                                                    }
                                                }}
                                            >
                                                <input
                                                    type="text"
                                                    value={chatInput}
                                                    onChange={(e) => setChatInput(e.target.value)}
                                                    placeholder={activeChannel === 'mafia' ? 'Send a secret message to the Family... (Simulated UI)' : 'Say something to the room... (Simulated UI)'}
                                                    disabled={!isAlive}
                                                    className={`flex-1 h-12 bg-neutral-950 border ${activeChannel === 'mafia' ? 'border-red-900/30 focus:border-red-600 text-red-200 placeholder:text-red-900/50' : 'border-neutral-800 focus:border-neutral-500'} rounded px-4 flex items-center text-neutral-300 text-sm focus:outline-none transition-colors disabled:opacity-50`}
                                                />
                                                <button
                                                    type="submit"
                                                    disabled={!chatInput.trim() || !isAlive}
                                                    className={`w-12 h-12 flex items-center justify-center rounded transition-colors disabled:opacity-50 text-white ${activeChannel === 'mafia' ? 'bg-red-900/50 hover:bg-red-600' : 'bg-neutral-800 hover:bg-neutral-700'}`}
                                                >
                                                    <Send className="w-4 h-4" />
                                                </button>
                                            </form>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right Sidebar: Interaction & Identity */}
                    <div className="w-full md:w-80 md:border-l border-neutral-900 bg-[#0c0c0c] p-6 md:p-8 flex flex-col shrink-0 md:overflow-y-auto h-full z-20 order-1 md:order-3 min-h-[400px] md:min-h-0">
                        <div className="flex-1">
                            {myRole && room.status !== 'finished' && (
                                <>
                                    <div className="mb-10 text-center">
                                        <div className="text-[10px] font-black text-red-500 uppercase tracking-[0.4em] mb-3">Identity</div>
                                        <h2 className="text-4xl md:text-5xl font-black text-white tracking-tighter uppercase mb-2 leading-none">
                                            {myRole.role}
                                        </h2>
                                        <p className="text-[11px] text-neutral-500 uppercase font-bold tracking-widest">{myRole.role === 'mafia' ? 'Hidden Influence' : myRole.role === 'coordinator' ? 'Game Master' : 'Town Resident'}</p>
                                    </div>

                                    {myRole.nightResult && (
                                        <div className="mb-6 p-4 rounded bg-neutral-900 border border-neutral-800 text-xs text-neutral-400 font-mono">
                                            <span className="text-blue-500">SYS_INFO:</span> Target is {myRole.nightResult}.
                                        </div>
                                    )}

                                    <div className="space-y-8">
                                        {isAlive && myRole.role !== 'coordinator' && (room.status === 'day' || (room.status === 'night' && myRole.role !== 'villager' && myRole.role !== 'mafia')) ? (
                                            <>
                                                <section>
                                                    <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4 flex justify-between">
                                                        <span>Select Target</span>
                                                        {room.status === 'day' && <span>Votes (Hidden)</span>}
                                                    </h3>
                                                    <div className="grid grid-cols-1 gap-2">
                                                        {players.filter(p => p.isAlive && p.userId !== user.uid).map(p => {
                                                            const alreadyActed = room.status === 'day' ? !!myPlayer?.vote : !!myRole?.actionTarget;
                                                            const targetId = room.status === 'day' ? myPlayer?.vote : myRole?.actionTarget;
                                                            const isSelected = alreadyActed ? targetId === p.userId : selectedTarget === p.userId;
                                                            
                                                            return (
                                                                <div 
                                                                    key={p.userId}
                                                                    onClick={() => !alreadyActed && setSelectedTarget(p.userId)}
                                                                    className={`flex items-center justify-between p-3 rounded transition-colors ${
                                                                        isSelected ? 'bg-neutral-900 border-2 border-red-600' : 'bg-neutral-900 border border-neutral-800 hover:border-neutral-700'
                                                                    } ${alreadyActed ? 'opacity-80 cursor-default' : 'cursor-pointer'}`}
                                                                >
                                                                    <span className={`text-xs font-black uppercase flex-1 truncate mr-2 ${isSelected ? 'text-white' : 'text-neutral-400'}`}>{p.name}</span>
                                                                    
                                                                    {room.status === 'day' && alreadyActed && isSelected && (
                                                                        <span className="mr-3 bg-neutral-800 text-neutral-300 px-2 py-0.5 rounded text-[10px] font-mono shrink-0">
                                                                            VOTED
                                                                        </span>
                                                                    )}

                                                                    {isSelected ? (
                                                                        <div className="w-4 h-4 rounded-full bg-red-600 flex items-center justify-center shrink-0">
                                                                            <div className="w-2 h-2 rounded-full bg-white"></div>
                                                                        </div>
                                                                    ) : (
                                                                        <div className="w-4 h-4 rounded-full border-2 border-neutral-700 shrink-0"></div>
                                                                    )}
                                                                </div>
                                                            )
                                                        })}
                                                    </div>
                                                </section>

                                                <section>
                                                    <div>
                                                        <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4 flex items-center gap-2">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span> 
                                                            {room.status === 'night' ? 'Nightly Action' : 'Day Vote'}
                                                        </h3>
                                                        <button 
                                                            onClick={handleAction}
                                                            disabled={!selectedTarget || !!myPlayer?.vote || !!myRole?.actionTarget}
                                                            className="w-full py-5 bg-red-600 text-white font-black uppercase tracking-[0.2em] text-xs rounded shadow-2xl shadow-red-900/40 hover:scale-[1.02] active:scale-[0.98] transition-transform disabled:opacity-50 disabled:scale-100"
                                                        >
                                                            {myPlayer?.vote || myRole?.actionTarget ? 'CONFIRMED' : 'CONFIRM SELECTION'}
                                                        </button>
                                                    </div>
                                                </section>
                                            </>
                                        ) : (
                                            <div className="text-center p-6 border border-neutral-900 bg-neutral-950 rounded">
                                                <EyeOff className="w-8 h-8 text-neutral-700 mx-auto mb-2" />
                                                <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                                                    {!isAlive ? 'Deceased' : myRole.role === 'coordinator' ? 'You are the host. Moderate the game.' : 'Sleep phase. No actions.'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                            
                            {isAdmin && room.status !== 'finished' && (
                                <div className="mt-8 pt-8 border-t border-neutral-900">
                                    <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4">Host Admin</h3>
                                    <button 
                                        onClick={room.status === 'night' ? processNight : processDay}
                                        className="w-full py-3 bg-neutral-800 text-neutral-200 font-bold uppercase tracking-[0.2em] text-[10px] rounded hover:bg-neutral-700 transition-colors"
                                    >
                                        FORCE {room.status === 'night' ? 'TOWN AWAKE' : 'TOWN SLEEP'}
                                    </button>
                                </div>
                            )}

                        </div>
                        <div className="pt-6 border-t border-neutral-900 flex flex-col gap-2 mt-auto">
                            <div className="text-[10px] text-neutral-600 uppercase font-bold tracking-widest text-center">Mafia: The Game v4.0</div>
                            <div className="flex justify-center gap-3">
                                <div className="w-1 h-1 rounded-full bg-neutral-700"></div>
                                <div className="w-1 h-1 rounded-full bg-neutral-700"></div>
                                <div className="w-1 h-1 rounded-full bg-neutral-700"></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    </div>
  );
}
