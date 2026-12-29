import { db, auth } from './app.js';
import { ref, set, onValue, push, remove, update, serverTimestamp, query, orderByChild, limitToLast } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";
import * as UI from './ui.js';
import { currentChatUser, currentChatId } from './chat.js';

let localStream;
let remoteStream;
let peerConnection;
let currentCallRef;
let incomingCallData = null;

const rtcConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' }
    ]
};

// Tone.js Synth for Ringtone
let synth;
let ringLoop;

export function init() {
    document.getElementById('btn-call-voice').addEventListener('click', () => startCall('voice'));
    document.getElementById('btn-call-video').addEventListener('click', () => startCall('video'));

    document.getElementById('btn-hangup').addEventListener('click', endCall);
    document.getElementById('btn-decline').addEventListener('click', declineCall);
    document.getElementById('btn-accept').addEventListener('click', acceptCall);

    // Listen for incoming calls
    // const user = auth.currentUser; // Might differ if init called early, check in listen loop
}

export function loadCallHistory() {
    const user = auth.currentUser;
    if (!user) return;

    const historyRef = query(ref(db, `callHistory/${user.uid}`), orderByChild('timestamp'), limitToLast(20));
    onValue(historyRef, (snapshot) => {
        const logs = [];
        snapshot.forEach(child => {
            logs.push(child.val());
        });
        UI.renderCallLog(logs.reverse());
    });
}

function addToHistory(callData) {
    const user = auth.currentUser;
    if (!user) return;

    const newLogRef = push(ref(db, `callHistory/${user.uid}`));
    set(newLogRef, {
        ...callData,
        timestamp: serverTimestamp()
    });
}

export function listenForIncomingCalls(uid) {
    // Listen to calls/{callId} where callee == uid
    // Since Firebase doesn't support complex querying easily without index, 
    // we'll use a `incoming_calls/{uid}` node for simpler notification

    // Alternative: We push to `calls` and have an `incoming_calls/{uid}` listener
    const incomingRef = ref(db, `incoming_calls/${uid}`);
    onValue(incomingRef, (snapshot) => {
        const call = snapshot.val();
        if (call) {
            incomingCallData = call; // { callId, callerUid, callerName, type, ... }
            showIncomingCallUI(call);
            playRingtone();
        } else {
            // Call ended or picked up elsewhere
            UI.hideIncomingCallModal();
            stopRingtone();
        }
    });
}

export async function startCall(type) {
    if (!currentChatUser) return;

    // UI Setup
    UI.showScreen('call-overlay'); // Technically overlay is over everything
    document.getElementById('call-overlay').classList.remove('hidden');

    // Get Stream
    try {
        const constraints = {
            audio: true,
            video: type === 'video'
        };
        localStream = await navigator.mediaDevices.getUserMedia(constraints);
        document.getElementById('local-video').srcObject = localStream;

        // Create Call Document
        const callId = push(ref(db, 'calls')).key;
        currentCallRef = ref(db, `calls/${callId}`);

        // Notify Callee
        const calleeRef = ref(db, `incoming_calls/${currentChatUser.uid}`);
        await set(calleeRef, {
            callId,
            callerUid: auth.currentUser.uid,
            callerName: auth.currentUser.displayName || "Unknown",
            type
        });

        // Log Outgoing Call
        addToHistory({
            type: 'outgoing',
            mode: type, // video or voice
            otherName: currentChatUser.name,
            otherUid: currentChatUser.uid,
            otherDP: currentChatUser.dpUrl
        });

        // Init Peer Connection
        peerConnection = new RTCPeerConnection(rtcConfig);

        // Add Tracks
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        // Candidate Handling
        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                push(ref(db, `calls/${callId}/callerCandidates`), event.candidate.toJSON());
            }
        };

        // Remote Stream
        peerConnection.ontrack = (event) => {
            const stream = event.streams[0];
            if (!remoteStream) {
                remoteStream = stream;
                document.getElementById('remote-video').srcObject = remoteStream;
            }
        };

        // Create Offer
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);

        await update(currentCallRef, { offer: { type: offer.type, sdp: offer.sdp } });

        // Listen for Answer
        onValue(ref(db, `calls/${callId}/answer`), (snap) => {
            const data = snap.val();
            if (!peerConnection.currentRemoteDescription && data) {
                const answer = new RTCSessionDescription(data);
                peerConnection.setRemoteDescription(answer);
            }
        });

        // Listen for Remote Candidates (Callee)
        onValue(ref(db, `calls/${callId}/calleeCandidates`), (snap) => {
            snap.forEach(child => {
                peerConnection.addIceCandidate(new RTCIceCandidate(child.val()));
            });
        });

        // Listen for End Call
        onValue(ref(db, `calls/${callId}/status`), (snap) => {
            if (snap.val() === 'ended') {
                cleanupCall();
            }
        });

    } catch (e) {
        console.error("Error starting call:", e);
        alert("Could not start call: " + e.message);
        cleanupCall();
    }
}

async function acceptCall() {
    stopRingtone();
    UI.hideIncomingCallModal();
    document.getElementById('call-overlay').classList.remove('hidden');

    const callId = incomingCallData.callId;

    // Log Incoming Call
    addToHistory({
        type: 'incoming',
        mode: incomingCallData.type,
        otherName: incomingCallData.callerName,
        otherUid: incomingCallData.callerUid,
        otherDP: 'default_avatar.png' // or fetch profile if possible
    });

    currentCallRef = ref(db, `calls/${callId}`);

    // Get Stream
    try {
        // Assume video for now or check type
        const constraints = {
            audio: true,
            video: incomingCallData.type === 'video'
        };
        localStream = await navigator.mediaDevices.getUserMedia(constraints);
        document.getElementById('local-video').srcObject = localStream;

        peerConnection = new RTCPeerConnection(rtcConfig);

        localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                push(ref(db, `calls/${callId}/calleeCandidates`), event.candidate.toJSON());
            }
        };

        peerConnection.ontrack = (event) => {
            document.getElementById('remote-video').srcObject = event.streams[0];
        };

        // Get Offer
        import("https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js").then(async ({ get }) => {
            const snap = await get(ref(db, `calls/${callId}/offer`));
            const offer = snap.val();
            await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));

            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);

            await update(currentCallRef, { answer: { type: answer.type, sdp: answer.sdp } });

            // Listen for Remote Candidates (Caller)
            onValue(ref(db, `calls/${callId}/callerCandidates`), (snap) => {
                snap.forEach(child => {
                    peerConnection.addIceCandidate(new RTCIceCandidate(child.val()));
                });
            });

            // Remove incoming notification so it stops ringing on other devices
            remove(ref(db, `incoming_calls/${auth.currentUser.uid}`));
        });

    } catch (err) {
        console.error(err);
    }
}

function declineCall() {
    stopRingtone();
    UI.hideIncomingCallModal();
    // Remove incoming call node
    if (auth.currentUser) {
        remove(ref(db, `incoming_calls/${auth.currentUser.uid}`));
    }
}

function endCall() {
    if (currentCallRef) {
        update(currentCallRef, { status: 'ended' });
    }
    // Also remove incoming call if we are the caller cancelling
    if (currentChatUser) {
        // We might need to store who we are calling to cancel the request
        // For simple MVP: omit complex cancel logic, rely on 'ended' status or manual decline
    }
    cleanupCall();
}

function cleanupCall() {
    document.getElementById('call-overlay').classList.add('hidden');
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }
    if (peerConnection) {
        peerConnection.close();
    }
    localStream = null;
    peerConnection = null;
    currentCallRef = null;
}

// Tone.js Ringtone
async function playRingtone() {
    await Tone.start();
    synth = new Tone.Synth().toDestination();
    ringLoop = new Tone.Loop(time => {
        synth.triggerAttackRelease("C5", "8n", time);
        synth.triggerAttackRelease("E5", "8n", time + 0.2);
    }, "1n").start(0);
    Tone.Transport.start();
}

function stopRingtone() {
    if (ringLoop) {
        ringLoop.stop();
        ringLoop.dispose();
    }
    if (synth) synth.dispose();
    Tone.Transport.stop();
}

function showIncomingCallUI(call) {
    document.getElementById('incoming-call-modal').classList.remove('hidden');
    document.getElementById('caller-name').textContent = call.callerName || "Unknown";
    document.getElementById('call-type-label').textContent = `Incoming ${call.type} Call...`;
    // Would fetch avatar if we had it
}
