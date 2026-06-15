import { doc, setDoc, serverTimestamp, collection, addDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError } from './firebase';

export type Role = 'mafia' | 'doctor' | 'detective' | 'villager' | 'coordinator';
export type RoomStatus = 'waiting' | 'day' | 'night' | 'finished';

export async function createRoom(name: string, maxPlayers: number) {
    const user = auth.currentUser;
    if (!user) return null;

    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    
    try {
        await setDoc(doc(db, 'rooms', roomId), {
            name: name || `${user.displayName}'s Room`,
            adminId: user.uid,
            status: 'waiting',
            dayCount: 0,
            winner: null,
            story: [],
            maxPlayers,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
        
        await joinRoom(roomId, user.displayName || 'Host');
        return roomId;
    } catch (e) {
        handleFirestoreError(e, 'create' as any, `rooms/${roomId}`);
    }
}

export async function joinRoom(roomId: string, name: string) {
    const user = auth.currentUser;
    if (!user) return;
    
    const randomAvatar = `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${user.uid}&backgroundColor=transparent`;

    try {
        await setDoc(doc(db, 'rooms', roomId, 'players', user.uid), {
            name,
            isAlive: true,
            vote: null,
            isReady: false,
            userId: user.uid,
            avatar: randomAvatar
        });
    } catch (e) {
        handleFirestoreError(e, 'create' as any, `rooms/${roomId}/players/${user.uid}`);
    }
}

export async function sendMessage(roomId: string, text: string, channel: string = 'general') {
    const user = auth.currentUser;
    if (!user) return;

    try {
        await addDoc(collection(db, 'rooms', roomId, 'messages'), {
            text,
            senderId: user.uid,
            senderName: user.displayName || 'Player',
            channel,
            createdAt: serverTimestamp(),
        });
    } catch (e) {
        handleFirestoreError(e, 'create' as any, `rooms/${roomId}/messages`);
    }
}
