"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { auth, db, logIn, logOut } from '@/lib/firebase';
import { createRoom } from '@/lib/game';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { Loader2, Plus, LogIn, LogOut, ArrowRight, Skull, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface PublicRoom {
  id: string;
  name: string;
  maxPlayers: number;
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  
  const [roomName, setRoomName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(12);

  const [publicRooms, setPublicRooms] = useState<PublicRoom[]>([]);

  const router = useRouter();

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
      if (u) {
          setRoomName(`${u.displayName?.split(' ')[0]}'s Room`);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'rooms'), where('status', '==', 'waiting'));
    const unsub = onSnapshot(q, (snap) => {
        setPublicRooms(snap.docs.map(d => ({ id: d.id, ...d.data() } as PublicRoom)));
    });
    return () => unsub();
  }, [user]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    const roomId = await createRoom(roomName, maxPlayers);
    if (roomId) {
      router.push(`/${roomId}`);
    } else {
        setIsCreating(false);
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (joinCode.trim()) {
      router.push(`/${joinCode.trim().toUpperCase()}`);
    }
  };

  const joinRoomId = (id: string) => {
      router.push(`/${id}`);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080808] flex items-center justify-center text-neutral-100">
        <Loader2 className="w-8 h-8 animate-spin text-red-600" />
      </div>
    );
  }

  return (
    <main className="min-h-[100dvh] bg-[#080808] text-neutral-100 flex flex-col font-sans overflow-hidden select-none">
      <div className="h-16 bg-[#1a0505] border-b border-red-900/40 flex items-center justify-between px-8 z-20 shrink-0">
        <div className="flex items-center gap-6">
          <span className="text-3xl font-black tracking-tighter text-red-600 uppercase italic">MAFIA</span>
          <div className="h-6 w-px bg-red-900/50"></div>
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-[0.2em] text-red-500 font-bold leading-none">Session Server</span>
            <span className="text-xs font-mono text-neutral-400">Authentication</span>
          </div>
        </div>
        {user && (
           <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[10px] font-bold text-neutral-400 uppercase">{user.displayName || 'Player'}</div>
                <div className="text-[9px] text-green-500 font-bold uppercase tracking-widest">Connected</div>
              </div>
              <button onClick={logOut} title="Sign Out" className="w-10 h-10 rounded bg-red-600/10 border border-red-900/50 flex items-center justify-center text-red-500 hover:bg-red-600/20 transition-colors">
                <LogOut className="w-4 h-4" />
              </button>
           </div>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden relative">
         <div className="absolute inset-0 opacity-5 pointer-events-none flex items-center justify-center z-0">
            <h2 className="text-[18rem] font-black tracking-tighter">NOIR</h2>
         </div>

         <div className="flex-1 flex flex-col items-center p-6 relative z-10 overflow-y-auto">
            <motion.div 
               initial={{ opacity: 0, y: 20 }}
               animate={{ opacity: 1, y: 0 }}
               className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 mt-8"
            >
               {/* Left Column: Create & Join manual */}
               <div className="bg-[#0c0c0c] border border-neutral-900 p-8 flex flex-col rounded shadow-2xl h-fit">
                   <div className="text-center mb-10">
                       <h2 className="text-4xl font-black text-white tracking-tighter uppercase mb-2 leading-none">THE MAFIA</h2>
                       <p className="text-[11px] text-neutral-500 uppercase font-bold tracking-widest">Lobby Directory</p>
                   </div>

                   {!user ? (
                       <div className="space-y-6 text-center">
                           <p className="text-xs text-neutral-400 uppercase tracking-widest font-bold mb-4">Sign in to uncover the truth.</p>
                           <button onClick={logIn} className="w-full py-5 bg-red-600 text-white font-black uppercase tracking-[0.2em] text-xs rounded shadow-lg hover:scale-[1.02] active:scale-[0.98] transition-transform flex items-center justify-center gap-2">
                             <LogIn className="w-4 h-4" /> Sign In With Google
                           </button>
                       </div>
                   ) : (
                       <div className="space-y-6">
                           <AnimatePresence mode="wait">
                               {!showCreateForm ? (
                                   <motion.div key="menu" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="space-y-6">
                                       <button onClick={() => setShowCreateForm(true)} className="w-full py-5 bg-red-600 text-white font-black uppercase tracking-[0.2em] text-xs rounded shadow-lg hover:scale-[1.02] active:scale-[0.98] transition-transform flex items-center justify-center gap-2">
                                           <Plus className="w-4 h-4" /> Create Game
                                       </button>
                                       <div className="pt-6 border-t border-neutral-900 flex flex-col gap-4">
                                           <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] flex items-center gap-2">
                                             <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span> Join By Code
                                           </h3>
                                           <form onSubmit={handleJoin} className="flex gap-4">
                                               <input type="text" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="CODE" className="flex-1 h-14 bg-neutral-950 border border-neutral-800 rounded px-6 flex items-center text-neutral-300 font-mono text-sm tracking-widest uppercase focus:outline-none focus:border-red-600 transition-colors" maxLength={6} />
                                               <button type="submit" disabled={joinCode.length < 4} className="w-14 h-14 bg-red-600 hover:bg-red-500 rounded flex items-center justify-center text-white transition-all disabled:opacity-50">
                                                   <ArrowRight className="w-5 h-5" />
                                               </button>
                                           </form>
                                       </div>
                                   </motion.div>
                               ) : (
                                   <motion.form key="create" onSubmit={handleCreate} initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="space-y-4">
                                        <div>
                                            <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-2 block">Room Name</label>
                                            <input type="text" required value={roomName} onChange={e => setRoomName(e.target.value)} className="w-full h-12 bg-neutral-950 border border-neutral-800 rounded px-4 text-neutral-300 font-mono text-sm uppercase focus:border-red-600 focus:outline-none transition-colors"/>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-2 block flex items-center justify-between">
                                                <span>Max Players</span>
                                                <span className="text-red-500">{maxPlayers}</span>
                                            </label>
                                            <input type="range" min="3" max="20" value={maxPlayers} onChange={e => setMaxPlayers(parseInt(e.target.value))} className="w-full accent-red-600"/>
                                        </div>
                                        <div className="flex gap-3 pt-4">
                                            <button type="button" onClick={() => setShowCreateForm(false)} className="flex-1 py-4 bg-neutral-900 text-neutral-400 font-black uppercase tracking-[0.2em] text-xs rounded hover:bg-neutral-800 transition-colors">
                                                Back
                                            </button>
                                            <button type="submit" disabled={isCreating} className="flex-1 py-4 bg-red-600 text-white font-black uppercase tracking-[0.2em] text-xs rounded shadow-lg hover:bg-red-500 transition-colors disabled:opacity-50 flex items-center justify-center">
                                               {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Host'}
                                            </button>
                                        </div>
                                   </motion.form>
                               )}
                           </AnimatePresence>
                       </div>
                   )}
               </div>

               {/* Right Column: Server Browser */}
               {user && (
                   <div className="bg-[#0c0c0c] border border-neutral-900 rounded shadow-2xl flex flex-col h-[500px]">
                       <div className="p-6 border-b border-neutral-900 flex justify-between items-center bg-[#111]">
                            <h3 className="text-xs font-bold text-neutral-400 uppercase tracking-[0.2em] flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span> Available Lobbies
                            </h3>
                            <span className="text-[10px] bg-neutral-800 px-2 py-1 rounded font-mono text-neutral-300">{publicRooms.length} Found</span>
                       </div>
                       <div className="flex-1 overflow-y-auto p-4 space-y-2">
                           {publicRooms.length === 0 ? (
                               <div className="h-full flex flex-col items-center justify-center text-neutral-600">
                                   <Skull className="w-8 h-8 mb-4 opacity-50" />
                                   <p className="text-[10px] uppercase tracking-widest font-bold">No active sessions</p>
                               </div>
                           ) : (
                               publicRooms.map(room => (
                                   <div key={room.id} onClick={() => joinRoomId(room.id)} className="p-4 bg-neutral-900 border border-neutral-800 rounded cursor-pointer hover:border-red-900/50 hover:bg-red-950/10 transition-colors group flex items-center justify-between">
                                       <div>
                                           <h4 className="text-sm font-black text-white uppercase tracking-tight mb-1 group-hover:text-red-400 transition-colors">{room.name}</h4>
                                           <div className="text-[10px] text-neutral-500 font-mono tracking-widest">ID: {room.id}</div>
                                       </div>
                                       <div className="flex flex-col items-end gap-2">
                                           <div className="flex items-center gap-1.5 text-neutral-400 text-xs font-mono">
                                               <Users className="w-3.5 h-3.5" />
                                               <span>? / {room.maxPlayers}</span>
                                           </div>
                                           <span className="text-[9px] uppercase tracking-widest font-bold text-green-500">Waiting</span>
                                       </div>
                                   </div>
                               ))
                           )}
                       </div>
                   </div>
               )}
            </motion.div>
         </div>
      </div>
    </main>
  );
}
