import { io } from "socket.io-client";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const CALL_ID = "6b2f29b4d0c81863327eaedf";
const SERVER_URL = "http://localhost:8000";

const rl = readline.createInterface({ input, output });

const patientToken = await rl.question("Enter PATIENT JWT: ");
const doctorToken = await rl.question("Enter DOCTOR JWT: ");

const patientSocket = io(SERVER_URL, {
  auth: { token: patientToken.trim() },
  reconnection: false,
});

const doctorSocket = io(SERVER_URL, {
  auth: { token: doctorToken.trim() },
  reconnection: false,
});

const connectSocket = (socket, label) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`${label} connection timed out`)),
      10000,
    );

    socket.once("connect", () => {
      clearTimeout(timeout);
      console.log(`${label} connected.`);
      resolve();
    });

    socket.once("connect_error", (error) => {
      clearTimeout(timeout);
      reject(new Error(`${label}: ${error.message}`));
    });
  });

const emitWithAck = (socket, event, payload) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`${event} acknowledgement timed out`)),
      10000,
    );

    socket.emit(event, payload, (response) => {
      clearTimeout(timeout);

      if (!response?.success) {
        reject(new Error(response?.message || `${event} failed`));
        return;
      }

      resolve(response);
    });
  });

const waitForEvent = (socket, event) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`${event} was not received`)),
      10000,
    );

    socket.once(event, (data) => {
      clearTimeout(timeout);
      resolve(data);
    });
  });

try {
  await Promise.all([
    connectSocket(patientSocket, "PATIENT"),
    connectSocket(doctorSocket, "DOCTOR"),
  ]);

  const patientJoin = await emitWithAck(patientSocket, "call:join", {
    callId: CALL_ID,
  });

  const doctorJoin = await emitWithAck(doctorSocket, "call:join", {
    callId: CALL_ID,
  });

  console.log("Both participants joined successfully.");

  // 1. Test SDP offer: patient -> doctor.
  const offerReceivedPromise = waitForEvent(doctorSocket, "call:offer");

  const offerAck = await emitWithAck(patientSocket, "call:offer", {
    callId: CALL_ID,
    offer: {
      type: "offer",
      sdp: "v=0\r\ns=-\r\nt=0 0\r\n",
    },
  });

  const receivedOffer = await offerReceivedPromise;

  console.log("OFFER ACK:", offerAck.success);
  console.log("OFFER RECEIVED BY DOCTOR:", !!receivedOffer.offer);

  // 2. Test SDP answer: doctor -> patient.
  const answerReceivedPromise = waitForEvent(patientSocket, "call:answer");

  const answerAck = await emitWithAck(doctorSocket, "call:answer", {
    callId: CALL_ID,
    answer: {
      type: "answer",
      sdp: "v=0\r\ns=-\r\nt=0 0\r\n",
    },
  });

  const receivedAnswer = await answerReceivedPromise;

  console.log("ANSWER ACK:", answerAck.success);
  console.log("ANSWER RECEIVED BY PATIENT:", !!receivedAnswer.answer);

  // 3. Test ICE candidate: patient -> doctor.
  const patientIceReceivedPromise = waitForEvent(
    doctorSocket,
    "call:ice-candidate",
  );

  const patientIceAck = await emitWithAck(patientSocket, "call:ice-candidate", {
    callId: CALL_ID,
    candidate: {
      candidate: "candidate:1 1 UDP 2122260223 192.0.2.1 5000 typ host",
      sdpMid: "0",
      sdpMLineIndex: 0,
    },
  });

  const receivedPatientIce = await patientIceReceivedPromise;

  console.log("PATIENT ICE ACK:", patientIceAck.success);
  console.log(
    "ICE CANDIDATE RECEIVED BY DOCTOR:",
    !!receivedPatientIce.candidate,
  );

  // 4. Test ICE candidate: doctor -> patient.
  const doctorIceReceivedPromise = waitForEvent(
    patientSocket,
    "call:ice-candidate",
  );

  const doctorIceAck = await emitWithAck(doctorSocket, "call:ice-candidate", {
    callId: CALL_ID,
    candidate: {
      candidate: "candidate:2 1 UDP 2122260223 192.0.2.2 5001 typ host",
      sdpMid: "0",
      sdpMLineIndex: 0,
    },
  });

  const receivedDoctorIce = await doctorIceReceivedPromise;

  console.log("DOCTOR ICE ACK:", doctorIceAck.success);
  console.log(
    "ICE CANDIDATE RECEIVED BY PATIENT:",
    !!receivedDoctorIce.candidate,
  );

  console.log("\nSUCCESS: All WebRTC signalling tests passed.");
} catch (error) {
  console.error("\nTEST FAILED:", error.message);
} finally {
  patientSocket.disconnect();
  doctorSocket.disconnect();
  rl.close();
}
