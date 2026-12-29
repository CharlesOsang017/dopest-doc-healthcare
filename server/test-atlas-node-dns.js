import dns from "node:dns/promises";

const hosts = [
  "ac-uatb7kp-shard-00-00.kdkfu8e.mongodb.net",
  "ac-uatb7kp-shard-00-01.kdkfu8e.mongodb.net",
  "ac-uatb7kp-shard-00-02.kdkfu8e.mongodb.net",
];

for (const host of hosts) {
  try {
    const result = await dns.lookup(host);
    console.log(host, "=>", result.address);
  } catch (error) {
    console.log(host, "=> FAILED:", error.code, error.message);
  }
}
