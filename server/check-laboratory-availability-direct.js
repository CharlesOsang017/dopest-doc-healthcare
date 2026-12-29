import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

try {
  const originalUri = process.env.MONGO_URI;

  if (!originalUri) {
    throw new Error("MONGO_URI is missing.");
  }

  const parsed = new URL(
    originalUri.replace(/^mongodb\+srv:/, "https:")
  );

  const hosts = [
    "ac-uatb7kp-shard-00-00.kdkfu8e.mongodb.net:27017",
    "ac-uatb7kp-shard-00-01.kdkfu8e.mongodb.net:27017",
    "ac-uatb7kp-shard-00-02.kdkfu8e.mongodb.net:27017",
  ];

  const credentials = parsed.username
    ? `${parsed.username}:${parsed.password}@`
    : "";

  const directUri =
    `mongodb://${credentials}${hosts.join(",")}` +
    `${parsed.pathname}?authSource=admin&tls=true&retryWrites=true&w=majority`;

  console.log("Connecting directly to Atlas...");

  await mongoose.connect(directUri, {
    serverSelectionTimeoutMS: 15000,
  });

  console.log("MongoDB Atlas connection successful.");

  const collection = mongoose.connection.collection(
    "laboratoryavailabilities"
  );

  const duplicates = await collection.aggregate([
    {
      $group: {
        _id: {
          laboratory: "$laboratory",
          dayOfWeek: "$dayOfWeek",
          availabilityType: "$availabilityType",
        },
        count: { $sum: 1 },
        records: {
          $push: {
            _id: "$_id",
            sessionName: "$sessionName",
            isActive: "$isActive",
            timeSlots: "$timeSlots",
          },
        },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();

  console.log(
    duplicates.length
      ? "Duplicate schedules found:"
      : "No duplicate schedules found."
  );

  if (duplicates.length) {
    console.dir(duplicates, { depth: null });
  }

  console.log(
    "Total availability records:",
    await collection.countDocuments()
  );
} catch (error) {
  console.error("Inspection failed:", error.message);
} finally {
  await mongoose.disconnect().catch(() => {});
}
