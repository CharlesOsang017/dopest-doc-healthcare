import PatientInsurancePolicy from "../models/patientInsurancePolicy.model.js";

const expireInsurancePolicies = async () => {
  try {
    const result = await PatientInsurancePolicy.updateMany(
      {
        status: "active",
        endDate: { $lt: new Date() },
      },
      {
        $set: {
          status: "expired",
        },
      },
    );

    if (result.modifiedCount > 0) {
      console.log(
        `Automatically expired ${result.modifiedCount} insurance policies.`,
      );
    }

    return result.modifiedCount;
  } catch (error) {
    console.error("Insurance policy expiration error:", error);
    return 0;
  }
};

export default expireInsurancePolicies;
