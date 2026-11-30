import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.route.js";
import patientProfileRoutes from "./routes/patientProfile.route.js";
import doctorProfileRoutes from "./routes/doctorProfile.route.js";
import doctorAvailabilityRoutes from "./routes/doctorAvailability.route.js";
import appointmentRoutes from "./routes/appointment.route.js";
import medicalRecordRoutes from "./routes/medicalRecord.route.js";
import prescriptionRoutes from "./routes/prescription.route.js";
import laboratoryProfileRoutes from "./routes/laboratoryProfile.route.js";
import laboratoryTestRoutes from "./routes/laboratoryTest.route.js";
import laboratoryOrderRoutes from "./routes/laboratoryOrder.route.js";
import chemistProfileRoutes from "./routes/chemistProfile.route.js";
import pharmacyMedicineRoutes from "./routes/pharmacyMedicine.route.js";
import pharmacyInventoryRoutes from "./routes/pharmacyInventory.route.js";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: "http://localhost:5173",
  }),
);
app.use(express.json());

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Dopest Doc Healthcare API is healthy and running!",
  });
});

// Authentication routes
app.use("/api/v1/auth", authRoutes);
// patient-profile routes
app.use("/api/v1/patient-profile", patientProfileRoutes);
// doctor-profile routes
app.use("/api/v1/doctor-profile", doctorProfileRoutes);
// doctor availability route
app.use("/api/v1/doctor-availability", doctorAvailabilityRoutes);
// appointments route
app.use("/api/v1/appointments", appointmentRoutes);
// medical records route
app.use("/api/v1/medical-records", medicalRecordRoutes);
// prescription route
app.use("/api/v1/prescriptions", prescriptionRoutes);
// laboratory route
app.use("/api/v1/laboratory-profiles", laboratoryProfileRoutes);
// laboratory tests route
app.use("/api/v1/laboratory-tests", laboratoryTestRoutes);
// laboratory orders route
app.use("/api/v1/laboratory-orders", laboratoryOrderRoutes);
// chemist profile route
app.use("/api/v1/chemist-profiles", chemistProfileRoutes);
// pharmacy medicines route
app.use("/api/v1/pharmacy-medicines", pharmacyMedicineRoutes);
// Medicine Inventory route
app.use("/api/v1/pharmacy-inventory", pharmacyInventoryRoutes);
export default app;
