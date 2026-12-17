import PatientInsurancePolicy from "../models/patientInsurancePolicy.model.js";
import Notification from "../models/notification.model.js";

const expireInsurancePolicies = async (io = null) => {
  try {
    const expiredPolicies = await PatientInsurancePolicy.find({
      status: "active",
      endDate: { $lt: new Date() },
    }).select("_id patient policyNumber");

    let expiredCount = 0;

    for (const policy of expiredPolicies) {
      const updatedPolicy = await PatientInsurancePolicy.findOneAndUpdate(
        {
          _id: policy._id,
          status: "active",
          endDate: { $lt: new Date() },
        },
        {
          $set: { status: "expired" },
        },
        { new: true },
      );

      if (!updatedPolicy) continue;

      expiredCount++;

      try {
        const notification = await Notification.create({
          recipient: policy.patient,
          type: "insurance-policy-update",
          title: "Insurance policy expired",
          message: `Your insurance policy ${policy.policyNumber} has expired.`,
          relatedInsurancePolicy: policy._id,
        });

        if (io) {
          io.to(`user:${policy.patient.toString()}`).emit(
            "notification:insurance-policy-update",
            notification,
          );
        }
      } catch (notificationError) {
        console.error(
          `Insurance expiration notification error for policy ${policy._id}:`,
          notificationError,
        );
      }
    }

    if (expiredCount > 0) {
      console.log(`Automatically expired ${expiredCount} insurance policies.`);
    }

    return expiredCount;
  } catch (error) {
    console.error("Insurance policy expiration error:", error);
    return 0;
  }
};

export default expireInsurancePolicies;
