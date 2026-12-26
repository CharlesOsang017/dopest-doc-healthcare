import { io } from "socket.io-client";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const CALL_ID = "6b2f29b4d0c81863327eaedf";
const SERVER_URL = "http://localhost:8000";

const rl = readline.createInterface({ input, output });

const token = await rl.question("Enter PARTICIPANT JWT: ");

const socket = io(SERVER_URL, {
  auth: { token: token.trim() },
  reconnection: false,
});

try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Connection timed out.")),
      10000,
    );

    socket.once("connect", () => {
      clearTimeout(timeout);
      console.log("PARTICIPANT CONNECTED.");
      resolve();
    });

    socket.once("connect_error", (error) => {
      clearTimeout(timeout);
      reject(new Error(error.message));
    });
  });

  const joinResponse = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Join acknowledgement timed out.")),
      10000,
    );

    socket.emit("call:join", { callId: CALL_ID }, (result) => {
      clearTimeout(timeout);
      resolve(result);
    });
  });

  console.log("\nENDED CALL JOIN RESPONSE:", joinResponse);

  if (joinResponse?.success) {
    throw new Error("SECURITY FAILURE: Joined an ended call.");
  }

  console.log("\nSUCCESS: Ended call room access was rejected.");

  const signalResponse = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Signal acknowledgement timed out.")),
      10000,
    );

    socket.emit(
      "call:offer",
      {
        callId: CALL_ID,
        offer: {
          type: "offer",
          sdp: "test-ended-call-sdp",
        },
      },
      (result) => {
        clearTimeout(timeout);
        resolve(result);
      },
    );
  });

  console.log("\nENDED CALL SIGNAL RESPONSE:", signalResponse);

  if (signalResponse?.success) {
    throw new Error("SECURITY FAILURE: Signal relayed for an ended call.");
  }

  console.log(
    "\nSUCCESS: Ended calls cannot join signalling rooms or relay offers.",
  );
} catch (error) {
  console.error("\nTEST FAILED:", error.message);
} finally {
  socket.disconnect();
  rl.close();
}
