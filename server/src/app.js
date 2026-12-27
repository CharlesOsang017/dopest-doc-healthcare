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
import pharmacyOrderRoutes from "./routes/pharmacyOrder.route.js";
import pharmacyPaymentRoutes from "./routes/pharmacyPayment.route.js";
import laboratoryAvailabilityRoutes from "./routes/laboratoryAvailability.route.js";
import laboratorySessionBookingRoutes from "./routes/laboratorySessionBooking.route.js";
import conversationRoutes from "./routes/conversation.route.js";
import messageRoutes from "./routes/message.route.js";
import notificationRoutes from "./routes/notification.route.js";
import callSessionRoutes from "./routes/callSession.route.js";
import emergencyAvailabilityRoutes from "./routes/emergencyAvailability.route.js";
import emergencyRequestRoutes from "./routes/emergencyRequest.route.js";
import homeCareServiceRoutes from "./routes/homeCareService.route.js";
import homeCareBookingRoutes from "./routes/homeCareBooking.route.js";
import medicalBlogRoutes from "./routes/medicalBlog.route.js";
import medicalBlogCommentRoutes from "./routes/medicalBlogComment.route.js";
import medicalBlogEngagementRoutes from "./routes/medicalBlogEngagement.route.js";
import medicalBlogReportRoutes from "./routes/medicalBlogReport.route.js";
import insuranceProviderRoutes from "./routes/insuranceProvider.route.js";
import insurancePlanRoutes from "./routes/insurancePlan.route.js";
import patientInsurancePolicyRoutes from "./routes/patientInsurancePolicy.route.js";
import insurancePolicyRenewalRoutes from "./routes/insurancePolicyRenewal.route.js";
import insuranceClaimRoutes from "./routes/insuranceClaim.route.js";
import whatsappWebhookRoutes from "./routes/whatsappWebhook.route.js";
import smsRoutes from "./routes/sms.route.js";
import hospitalProfileRoutes from "./routes/hospitalProfile.route.js";
import hospitalProcurementRoutes from "./routes/hospitalProcurement.route.js";
import hospitalDepartmentRoutes from "./routes/hospitalDepartment.route.js";
import hospitalDepartmentMemberRoutes from "./routes/hospitalDepartmentMember.route.js";
import hospitalProcurementBudgetRoutes from "./routes/hospitalProcurementBudget.route.js";
import hospitalStaffRoutes from "./routes/hospitalStaff.route.js";
import supplierProfileRoutes from "./routes/supplierProfile.route.js";
import hospitalRFQRoutes from "./routes/hospitalRFQ.route.js";
import hospitalInventoryRoutes from "./routes/hospitalInventory.route.js";
import medicalEquipmentRoutes from "./routes/medicalEquipment.route.js";
import medicalEquipmentOrderRoutes from "./routes/medicalEquipmentOrder.route.js";
import medicalEquipmentMaintenanceRoutes from "./routes/medicalEquipmentMaintenance.route.js";
import emailRoutes from "./routes/email.route.js";
import courierRoutes from "./routes/courier.route.js";
import deliveryTrackingRoutes from "./routes/deliveryTracking.route.js";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: "http://localhost:5173",
  }),
);

app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  }),
);

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Dopest Doc Healthcare API is healthy and running!",
  });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/patient-profile", patientProfileRoutes);
app.use("/api/v1/doctor-profile", doctorProfileRoutes);
app.use("/api/v1/hospital-profiles", hospitalProfileRoutes);
app.use(
  "/api/v1/hospital-procurement/budgets",
  hospitalProcurementBudgetRoutes,
);
app.use("/api/v1/hospital-procurement", hospitalProcurementRoutes);
app.use("/api/v1/hospital-departments", hospitalDepartmentRoutes);
app.use("/api/v1/hospital-department-members", hospitalDepartmentMemberRoutes);
app.use("/api/v1/hospital-inventory", hospitalInventoryRoutes);
app.use("/api/v1/doctor-availability", doctorAvailabilityRoutes);
app.use("/api/v1/appointments", appointmentRoutes);
app.use("/api/v1/medical-records", medicalRecordRoutes);
app.use("/api/v1/prescriptions", prescriptionRoutes);
app.use("/api/v1/laboratory-profiles", laboratoryProfileRoutes);
app.use("/api/v1/laboratory-tests", laboratoryTestRoutes);
app.use("/api/v1/laboratory-orders", laboratoryOrderRoutes);
app.use("/api/v1/chemist-profiles", chemistProfileRoutes);
app.use("/api/v1/supplier-profiles", supplierProfileRoutes);
app.use("/api/v1/medical-equipment", medicalEquipmentRoutes);
app.use("/api/v1/medical-equipment-orders", medicalEquipmentOrderRoutes);
app.use(
  "/api/v1/medical-equipment-maintenance",
  medicalEquipmentMaintenanceRoutes,
);
app.use("/api/v1/pharmacy-medicines", pharmacyMedicineRoutes);
app.use("/api/v1/pharmacy-inventory", pharmacyInventoryRoutes);
app.use("/api/v1/pharmacy-orders", pharmacyOrderRoutes);
app.use("/api/v1/pharmacy-payments", pharmacyPaymentRoutes);
app.use("/api/v1/laboratory-availability", laboratoryAvailabilityRoutes);
app.use("/api/v1/laboratory-session-bookings", laboratorySessionBookingRoutes);
app.use("/api/v1/conversations", conversationRoutes);
app.use("/api/v1/messages", messageRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/call-sessions", callSessionRoutes);
app.use("/api/v1/emergency-availability", emergencyAvailabilityRoutes);
app.use("/api/v1/emergency-requests", emergencyRequestRoutes);
app.use("/api/v1/home-care-services", homeCareServiceRoutes);
app.use("/api/v1/home-care-bookings", homeCareBookingRoutes);
app.use("/api/v1/medical-blogs", medicalBlogRoutes);
app.use("/api/v1/medical-blog-comments", medicalBlogCommentRoutes);
app.use("/api/v1/medical-blog-engagement", medicalBlogEngagementRoutes);
app.use("/api/v1/medical-blog-reports", medicalBlogReportRoutes);
app.use("/api/v1/insurance-providers", insuranceProviderRoutes);
app.use("/api/v1/insurance-plans", insurancePlanRoutes);
app.use("/api/v1/patient-insurance-policies", patientInsurancePolicyRoutes);
app.use("/api/v1/insurance-policy-renewals", insurancePolicyRenewalRoutes);
app.use("/api/v1/insurance-claims", insuranceClaimRoutes);
app.use("/api/v1/whatsapp", whatsappWebhookRoutes);
app.use("/api/v1/sms", smsRoutes);
app.use("/api/v1/hospital-staff", hospitalStaffRoutes);
app.use("/api/v1/hospital-rfqs", hospitalRFQRoutes);
app.use("/api/v1/email", emailRoutes);
app.use("/api/v1/couriers", courierRoutes);
app.use("/api/v1/delivery-tracking", deliveryTrackingRoutes);

export default app;
