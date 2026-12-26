import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { RTCPeerConnection } from "werift";

const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:8000/api/v1";

const CONNECTION_TIMEOUT_MS = 90000;
const TEST_MESSAGE = "Dopest Doc Metered TURN connectivity test";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitUntil = async (
  condition,
  description,
  timeoutMs = CONNECTION_TIMEOUT_MS,
) => {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (condition()) return;

    await wait(500);
  }

  throw new Error(`Timed out waiting for: ${description}`);
};

const getStatsArray = async (peer) => {
  const report = await peer.getStats();

  if (report && typeof report.values === "function") {
    return Array.from(report.values());
  }

  if (Array.isArray(report)) {
    return report;
  }

  return Object.values(report || {});
};

const getSelectedCandidatePair = async (peer) => {
  const stats = await getStatsArray(peer);

  const transport = stats.find(
    (item) => item.type === "transport" && item.selectedCandidatePairId,
  );

  let pair;

  if (transport) {
    pair = stats.find(
      (item) =>
        item.type === "candidate-pair" &&
        item.id === transport.selectedCandidatePairId,
    );
  }

  if (!pair) {
    pair = stats.find(
      (item) =>
        item.type === "candidate-pair" &&
        item.state === "succeeded" &&
        item.nominated === true,
    );
  }

  if (!pair) {
    throw new Error("No selected ICE candidate pair was found.");
  }

  const localCandidate = stats.find(
    (item) =>
      item.type === "local-candidate" && item.id === pair.localCandidateId,
  );

  const remoteCandidate = stats.find(
    (item) =>
      item.type === "remote-candidate" && item.id === pair.remoteCandidateId,
  );

  return {
    state: pair.state,
    nominated: pair.nominated,
    localCandidateType: localCandidate?.candidateType,
    remoteCandidateType: remoteCandidate?.candidateType,
    protocol: localCandidate?.protocol,
    relayProtocol: localCandidate?.relayProtocol,
  };
};

const main = async () => {
  const rl = readline.createInterface({
    input: stdin,
    output: stdout,
  });

  let patientPeer;
  let doctorPeer;

  try {
    console.log("\nDopest Doc - Metered TURN Connectivity Test\n");

    const token = (await rl.question("Enter patient/doctor JWT: ")).trim();

    if (!token) {
      throw new Error("JWT token is required.");
    }

    console.log("\nRequesting ICE configuration from backend...");

    const response = await fetch(`${API_BASE_URL}/call-sessions/ice-servers`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15000),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        result.message ||
          `ICE configuration request failed (${response.status}).`,
      );
    }

    if (!Array.isArray(result.iceServers) || result.iceServers.length === 0) {
      throw new Error("Backend returned no ICE servers.");
    }

    const hasTurnServer = result.iceServers.some((server) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];

      return urls.some(
        (url) =>
          typeof url === "string" &&
          (url.startsWith("turn:") || url.startsWith("turns:")),
      );
    });

    if (!hasTurnServer) {
      throw new Error("No TURN server was returned by Metered.");
    }

    console.log("ICE configuration retrieved successfully.");
    console.log(`Provider: ${result.provider}`);
    console.log(`ICE server entries: ${result.iceServers.length}`);
    console.log("TURN server: available");
    console.log("TURN credentials: received (hidden)");

    const configuration = {
      iceServers: result.iceServers,
      iceTransportPolicy: "relay",
      iceUseDefaultStunServer: false,
    };

    console.log("\nCreating two relay-only WebRTC peers...");

    patientPeer = new RTCPeerConnection(configuration);
    doctorPeer = new RTCPeerConnection(configuration);

    let receivedMessage = null;
    let remoteDataChannel = null;

    doctorPeer.ondatachannel = (event) => {
      remoteDataChannel = event.channel;

      remoteDataChannel.onmessage = (messageEvent) => {
        receivedMessage = messageEvent.data;
      };
    };

    patientPeer.onIceCandidateError.subscribe((error) => {
      console.error("Patient ICE gathering error:", error.message);
    });

    doctorPeer.onIceCandidateError.subscribe((error) => {
      console.error("Doctor ICE gathering error:", error.message);
    });

    const patientDataChannel = patientPeer.createDataChannel(
      "dopest-doc-turn-test",
    );

    console.log("Creating SDP offer...");

    const offer = await patientPeer.createOffer();
    await patientPeer.setLocalDescription(offer);

    console.log("Patient ICE gathering completed.");

    await doctorPeer.setRemoteDescription(patientPeer.localDescription);

    const answer = await doctorPeer.createAnswer();
    await doctorPeer.setLocalDescription(answer);

    console.log("Doctor ICE gathering completed.");

    await patientPeer.setRemoteDescription(doctorPeer.localDescription);

    console.log("SDP negotiation completed.");

    console.log("\nWaiting for TURN-relayed connection...");

    await waitUntil(
      () =>
        patientPeer.connectionState === "connected" &&
        doctorPeer.connectionState === "connected" &&
        patientDataChannel.readyState === "open" &&
        remoteDataChannel?.readyState === "open",
      "both peers and data channel to connect",
    );

    console.log("Both WebRTC peers connected.");
    console.log("Data channel opened.");

    console.log("\nSending test message...");

    patientDataChannel.send(TEST_MESSAGE);

    await waitUntil(
      () => receivedMessage === TEST_MESSAGE,
      "test message delivery",
    );

    console.log("Test message successfully delivered.");
    console.log(`Received: ${receivedMessage}`);

    console.log("\nInspecting selected ICE candidate pairs...");

    const patientPair = await getSelectedCandidatePair(patientPeer);
    const doctorPair = await getSelectedCandidatePair(doctorPeer);

    console.log("\nPATIENT PEER SELECTED PAIR:");
    console.log(patientPair);

    console.log("\nDOCTOR PEER SELECTED PAIR:");
    console.log(doctorPair);

    const patientUsesRelay =
      patientPair.localCandidateType === "relay" &&
      patientPair.remoteCandidateType === "relay";

    const doctorUsesRelay =
      doctorPair.localCandidateType === "relay" &&
      doctorPair.remoteCandidateType === "relay";

    if (!patientUsesRelay || !doctorUsesRelay) {
      throw new Error(
        "The connection succeeded, but relay candidate verification failed.",
      );
    }

    console.log("\n========================================");
    console.log("SUCCESS: METERED TURN CONNECTIVITY VERIFIED");
    console.log("========================================");
    console.log("Both peers connected using relay candidates.");
    console.log("Data channel message delivery passed.");
    console.log("Relay-only policy was enforced.");
  } finally {
    if (patientPeer) {
      patientPeer.close();
    }

    if (doctorPeer) {
      doctorPeer.close();
    }

    rl.close();
  }
};

main().catch((error) => {
  console.error("\nTURN CONNECTIVITY TEST FAILED:");
  console.error(error.message);
  process.exitCode = 1;
});
