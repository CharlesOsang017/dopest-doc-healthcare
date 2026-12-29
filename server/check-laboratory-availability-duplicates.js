import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

try {
  await mongoose.connect(process.env.MONGO_URI);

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
    {
      $match: {
        count: { $gt: 1 },
      },
    },
    {
      $sort: {
        count: -1,
      },
    },
  ]).toArray();

  if (duplicates.length === 0) {
    console.log("No duplicate laboratory schedules found.");
  } else {
    console.log("Duplicate laboratory schedules found:");
    console.dir(duplicates, { depth: null });
  }

  const total = await collection.countDocuments();

  console.log("\nTotal availability records:", total);
} catch (error) {
  console.error("Inspection failed:", error.message);
} finally {
  await mongoose.disconnect();
}
