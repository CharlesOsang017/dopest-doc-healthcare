import { z } from "zod";
import { daysOfWeek } from "./utils/daysOfWeek.js";
import mongoose from "mongoose";

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8),
  phone: z.string().trim().optional().default(""),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const createCourierSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(8).max(100),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+?254|0)?[17]\d{8}$/, "Enter a valid Kenyan phone number.")
      .transform((phone) => {
        const digits = phone.replace(/\D/g, "");

        if (digits.startsWith("254")) {
          return `+${digits}`;
        }

        if (digits.startsWith("0")) {
          return `+254${digits.slice(1)}`;
        }

        return `+254${digits}`;
      }),
  })
  .strict();

export const updateCourierStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const requestWhatsAppVerificationSchema = z
  .object({
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+?254|0)?[17]\d{8}$/, "Enter a valid Kenyan phone number.")
      .transform((phone) => {
        const digits = phone.replace(/\D/g, "");

        if (digits.startsWith("254")) {
          return `+${digits}`;
        }

        if (digits.startsWith("0")) {
          return `+254${digits.slice(1)}`;
        }

        return `+254${digits}`;
      }),
  })
  .strict();

export const verifyWhatsAppOtpSchema = z
  .object({
    otp: z.string().regex(/^\d{6}$/, "OTP must contain exactly 6 digits."),
  })
  .strict();

export const updateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(20).optional(),
  })
  .strict();

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8),
  })
  .strict();

export const patientProfileSchema = z
  .object({
    dateOfBirth: z.coerce.date().optional(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional(),

    address: z
      .object({
        street: z.string().trim().max(150).optional(),
        city: z.string().trim().max(100).optional(),
        county: z.string().trim().max(100).optional(),
        country: z.string().trim().max(100).optional(),
      })
      .strict()
      .optional(),

    emergencyContact: z
      .object({
        name: z.string().trim().max(100).optional(),
        relationship: z.string().trim().max(50).optional(),
        phone: z.string().trim().max(20).optional(),
      })
      .strict()
      .optional(),

    profilePhoto: z.string().url().optional(),
  })
  .strict();

export const doctorProfileSchema = z
  .object({
    specialization: z.string().trim().min(2).max(100),

    qualifications: z.array(z.string().trim().min(2).max(150)).min(1),

    licenseNumber: z.string().trim().min(3).max(50),

    yearsOfExperience: z.number().min(0).max(80).optional(),

    consultationFee: z.number().min(0).optional(),

    bio: z.string().trim().max(1000).optional(),

    languages: z.array(z.string().trim().min(2).max(50)).optional(),

    address: z
      .object({
        street: z.string().trim().max(200).optional(),
        city: z.string().trim().max(100).optional(),
        county: z.string().trim().max(100).optional(),
        country: z.string().trim().max(100).optional(),
      })
      .strict()
      .optional(),

    coordinates: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .strict()
      .optional(),
  })
  .strict();

export const rejectionSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const timeSlotSchema = z
  .object({
    startTime: z
      .string()
      .regex(
        /^([01]\d|2[0-3]):([0-5]\d)$/,
        "Start time must use HH:mm format.",
      ),
    endTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "End time must use HH:mm format."),
  })
  .strict();

export const weeklyScheduleSchema = z
  .object({
    weeklySchedule: z
      .array(
        z
          .object({
            day: z.enum(daysOfWeek),
            slots: z.array(timeSlotSchema),
          })
          .strict(),
      )
      .max(7)
      .optional(),

    slotDuration: z.number().int().min(5).max(240).optional(),

    isAcceptingAppointments: z.boolean().optional(),
  })
  .strict();

export const bookingSchema = z
  .object({
    doctorId: z
      .string()
      .refine(
        (value) => mongoose.Types.ObjectId.isValid(value),
        "Invalid doctor ID.",
      ),
    appointmentDate: z
      .string()
      .regex(
        /^\d{4}-\d{2}-\d{2}$/,
        "Appointment date must use YYYY-MM-DD format.",
      ),
    startTime: z
      .string()
      .regex(
        /^([01]\d|2[0-3]):([0-5]\d)$/,
        "Start time must use HH:mm format.",
      ),
    reason: z.string().trim().min(5).max(1000),
    consultationType: z.enum(["in-person", "online"]).optional(),
  })
  .strict();

export const cancelAppointmentSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const rescheduleAppointmentSchema = z
  .object({
    appointmentDate: z
      .string()
      .regex(
        /^\d{4}-\d{2}-\d{2}$/,
        "Appointment date must use YYYY-MM-DD format.",
      ),
    startTime: z
      .string()
      .regex(
        /^([01]\d|2[0-3]):([0-5]\d)$/,
        "Start time must use HH:mm format.",
      ),
  })
  .strict();

export const medicalRecordSchema = z.object({
  patientId: z
    .string()
    .refine(
      (value) => mongoose.Types.ObjectId.isValid(value),
      "Invalid patient ID.",
    ),

  appointmentId: z
    .string()
    .refine(
      (value) => mongoose.Types.ObjectId.isValid(value),
      "Invalid appointment ID.",
    )
    .optional(),

  recordType: z.enum([
    "consultation",
    "diagnosis",
    "lab-result",
    "imaging",
    "procedure",
    "vaccination",
    "other",
  ]),

  title: z.string().trim().min(3).max(200),

  description: z.string().trim().max(3000).optional(),

  diagnosis: z.string().trim().max(2000).optional(),

  symptoms: z.array(z.string().trim().min(1).max(200)).max(30).optional(),

  treatment: z.string().trim().max(3000).optional(),

  notes: z.string().trim().max(3000).optional(),

  recordedAt: z.coerce.date().optional(),
});

export const updateMedicalRecordSchema = z
  .object({
    recordType: z
      .enum([
        "consultation",
        "diagnosis",
        "lab-result",
        "imaging",
        "procedure",
        "vaccination",
        "other",
      ])
      .optional(),

    title: z.string().trim().min(3).max(200).optional(),

    description: z.string().trim().max(3000).optional(),

    diagnosis: z.string().trim().max(2000).optional(),

    symptoms: z.array(z.string().trim().min(1).max(200)).max(30).optional(),

    treatment: z.string().trim().max(3000).optional(),

    notes: z.string().trim().max(3000).optional(),

    recordedAt: z.coerce.date().optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update.",
  );

export const prescriptionSchema = z
  .object({
    patientId: z
      .string()
      .refine(
        (value) => mongoose.Types.ObjectId.isValid(value),
        "Invalid patient ID.",
      ),
    appointmentId: z
      .string()
      .refine(
        (value) => mongoose.Types.ObjectId.isValid(value),
        "Invalid appointment ID.",
      )
      .optional(),
    medicalRecordId: z
      .string()
      .refine(
        (value) => mongoose.Types.ObjectId.isValid(value),
        "Invalid medical record ID.",
      )
      .optional(),
    items: z
      .array(
        z
          .object({
            medicationName: z.string().trim().min(2).max(200),
            strength: z.string().trim().max(100).optional(),
            dosage: z.string().trim().min(1).max(200),
            route: z.string().trim().max(100).optional(),
            frequency: z.string().trim().min(1).max(200),
            duration: z.string().trim().min(1).max(100),
            quantity: z.number().int().min(1),
            instructions: z.string().trim().max(1000).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const addressSchema = z.object({
  street: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  county: z.string().trim().max(100).optional(),
  country: z.string().trim().max(100).optional(),
});

export const createProfileSchema = z.object({
  laboratoryName: z.string().trim().min(2).max(200),
  registrationNumber: z.string().trim().min(2).max(100),
  contactPerson: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().email().optional().or(z.literal("")),
  address: addressSchema.optional(),
  services: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  operatingHours: z.string().trim().max(200).optional(),
});

export const createTestSchema = z.object({
  testName: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional(),
  category: z.string().trim().max(100).optional(),
  price: z.number().finite().min(0),
  preparationInstructions: z.string().trim().max(1000).optional(),
  sampleType: z.string().trim().max(100).optional(),
  estimatedTurnaround: z.string().trim().max(100).optional(),
});

export const createLaboratoryOrderSchema = z
  .object({
    laboratoryId: z
      .string()
      .refine(
        (value) => mongoose.Types.ObjectId.isValid(value),
        "Invalid laboratory ID.",
      ),

    testIds: z
      .array(
        z
          .string()
          .refine(
            (value) => mongoose.Types.ObjectId.isValid(value),
            "Invalid laboratory test ID.",
          ),
      )
      .min(1)
      .max(30),

    clinicalNotes: z.string().trim().max(2000).optional(),
  })
  .refine((data) => new Set(data.testIds).size === data.testIds.length, {
    message: "Duplicate laboratory tests are not allowed.",
    path: ["testIds"],
  });

export const createChemistProfileSchema = z.object({
  pharmacyName: z.string().trim().min(2).max(200),
  licenseNumber: z.string().trim().min(2).max(100),
  contactPerson: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().max(150).optional().or(z.literal("")),
  address: addressSchema.optional(),
  services: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  operatingHours: z.string().trim().max(500).optional(),
});

export const validationSchema = z.object({
  isVerified: z.boolean(),
  verificationNotes: z.string().trim().max(1000).optional(),
});

export const medicineSchema = z.object({
  medicineName: z.string().trim().min(2).max(200),
  genericName: z.string().trim().max(200).optional(),
  brandName: z.string().trim().max(200).optional(),
  category: z.string().trim().max(100).optional(),
  description: z.string().trim().max(2000).optional(),
  strength: z.string().trim().max(100).optional(),
  dosageForm: z.string().trim().max(100).optional(),
  packSize: z.string().trim().max(100).optional(),
  price: z.number().int().min(0),
  stockQuantity: z.number().int().min(0),

  lowStockThreshold: z.number().int().min(0).max(1000000).optional(),
  reorderQuantity: z.number().int().positive().max(1000000).optional(),
  autoReorderEnabled: z.boolean().optional(),

  requiresPrescription: z.boolean().optional(),
  manufacturer: z.string().trim().max(200).optional(),
  expiryDate: z.coerce.date().nullable().optional(),
});

export const inventoryAdjustmentSchema = z.object({
  movementType: z.enum([
    "stock-in",
    "stock-out",
    "adjustment",
    "return",
    "expired",
    "damaged",
  ]),
  quantity: z.number().int().positive(),
  reason: z.string().trim().min(3).max(1000),
  reference: z.string().trim().max(200).optional(),
});

export const createPharmacyOrderSchema = z.object({
  items: z
    .array(
      z.object({
        medicineId: z.string().regex(/^[a-f\d]{24}$/i),
        quantity: z.number().int().positive(),
        prescriptionId: z
          .string()
          .regex(/^[a-f\d]{24}$/i)
          .optional(),
      }),
    )
    .min(1)
    .max(30),

  fulfillmentMethod: z.enum(["delivery", "pickup"]),

  deliveryAddress: z
    .object({
      recipientName: z.string().trim().max(150).optional(),
      phone: z.string().trim().max(30).optional(),
      street: z.string().trim().max(200).optional(),
      city: z.string().trim().max(100).optional(),
      county: z.string().trim().max(100).optional(),
      country: z.string().trim().max(100).optional(),
      deliveryInstructions: z.string().trim().max(1000).optional(),
    })
    .optional(),

  paymentMethod: z
    .enum([
      "mpesa",
      "card",
      "bank-transfer",
      "cash-on-delivery",
      "cash-on-pickup",
    ])
    .optional(),

  notes: z.string().trim().max(2000).optional(),
});

export const rejectPharmacyOrderSchema = z.object({
  rejectionReason: z.string().trim().min(3).max(1000),
});

export const updatePharmacyOrderProgressSchema = z.object({
  status: z.enum([
    "processing",
    "ready-for-pickup",
    "out-for-delivery",
    "delivered",
  ]),
  trackingNumber: z.string().trim().max(200).optional(),
});
export const cancelPharmacyOrderSchema = z.object({
  cancellationReason: z.string().trim().min(3).max(1000),
});

export const initiatePaymentSchema = z.object({
  orderId: z.string().regex(/^[a-f\d]{24}$/i),
  phoneNumber: z.string().regex(/^254[17]\d{8}$/),
});

export const createPharmacyRefundSchema = z.object({
  paymentId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid payment ID."),

  reason: z
    .string()
    .trim()
    .min(10, "Please provide a refund reason of at least 10 characters.")
    .max(1000, "Refund reason cannot exceed 1000 characters."),
});

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

const availabilityTimeSlotSchema = z.object({
  startTime: z.string().regex(timePattern, "Invalid start time. Use HH:mm."),
  endTime: z.string().regex(timePattern, "Invalid end time. Use HH:mm."),
  capacity: z.number().int().min(1).default(1),
  isAvailable: z.boolean().optional().default(true),
});

export const createAvailabilitySchema = z
  .object({
    dayOfWeek: z.enum([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ]),

    availabilityType: z.enum(["fixed-slots", "daily-sessions"]),

    sessionName: z.string().trim().max(100).optional().default(""),

    timeSlots: z.array(availabilityTimeSlotSchema).min(1),
  })
  .superRefine((data, ctx) => {
    if (
      data.availabilityType === "daily-sessions" &&
      !data.sessionName.trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sessionName"],
        message: "A session name is required for daily sessions.",
      });
    }

    if (
      data.availabilityType === "daily-sessions" &&
      data.timeSlots.length !== 1
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["timeSlots"],
        message: "A daily session must contain exactly one time range.",
      });
    }

    const sortedSlots = [...data.timeSlots].sort((a, b) =>
      a.startTime.localeCompare(b.startTime),
    );

    for (let i = 0; i < sortedSlots.length; i++) {
      const current = sortedSlots[i];

      if (current.startTime >= current.endTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["timeSlots"],
          message: "Every end time must be later than its start time.",
        });
      }

      if (i > 0 && sortedSlots[i - 1].endTime > current.startTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["timeSlots"],
          message: "Time slots must not overlap.",
        });
      }
    }
  });

export const updateAvailabilitySchema = z.object({
  dayOfWeek: z
    .enum([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ])
    .optional(),

  availabilityType: z.enum(["fixed-slots", "daily-sessions"]).optional(),

  sessionName: z.string().trim().max(100).optional(),

  timeSlots: z.array(availabilityTimeSlotSchema).optional(),
});

export const emergencyAvailabilitySchema = z
  .object({
    isAvailable: z.boolean(),

    serviceRadiusKm: z.number().min(1).max(500),

    location: z
      .object({
        address: z.string().trim().max(500).optional().default(""),
        city: z.string().trim().max(100).optional().default(""),
        county: z.string().trim().max(100).optional().default(""),
        country: z.string().trim().min(2).max(100).default("Kenya"),

        coordinates: z
          .object({
            latitude: z.number().min(-90).max(90).nullable(),
            longitude: z.number().min(-180).max(180).nullable(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const emergencyRequestSchema = z
  .object({
    emergencyType: z.enum([
      "medical",
      "accident",
      "injury",
      "breathing-difficulty",
      "cardiac",
      "other",
    ]),

    severity: z.enum(["low", "moderate", "high", "critical"]),

    description: z.string().trim().min(5).max(2000),

    symptoms: z
      .array(z.string().trim().min(2).max(200))
      .max(30)
      .optional()
      .default([]),

    location: z
      .object({
        address: z.string().trim().min(3).max(500),
        city: z.string().trim().max(100).optional().default(""),
        county: z.string().trim().max(100).optional().default(""),
        country: z.string().trim().min(2).max(100).default("Kenya"),

        coordinates: z
          .object({
            latitude: z.number().min(-90).max(90).nullable().optional(),
            longitude: z.number().min(-180).max(180).nullable().optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
  })
  .strict();

export const homeCareServiceSchema = z
  .object({
    name: z.string().trim().min(3).max(150),
    category: z.enum([
      "nursing",
      "doctor-consultation",
      "physiotherapy",
      "elderly-care",
      "wound-care",
      "laboratory",
      "other",
    ]),
    description: z.string().trim().min(5).max(2000),
    price: z.number().min(0),
    currency: z
      .string()
      .trim()
      .length(3)
      .toUpperCase()
      .optional()
      .default("KES"),
    serviceRadiusKm: z.number().min(1).max(500).optional().default(20),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const homeCareBookingSchema = z
  .object({
    serviceId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    appointmentDate: z.coerce.date(),
    address: z.string().trim().min(3).max(500),
    city: z.string().trim().max(100).optional().default(""),
    county: z.string().trim().max(100).optional().default(""),
    patientNotes: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

export const medicalBlogSchema = z
  .object({
    title: z.string().trim().min(5).max(200),
    excerpt: z.string().trim().min(10).max(500),
    content: z.string().trim().min(50),
    category: z.enum([
      "general-health",
      "nutrition",
      "mental-health",
      "fitness",
      "diseases",
      "medication",
      "prevention",
      "other",
    ]),
    tags: z.array(z.string().trim().min(2).max(30)).optional().default([]),
    coverImage: z.string().trim().optional().default(""),
    status: z.enum(["draft", "published"]).optional().default("draft"),
  })
  .strict();

export const medicalBlogCommentSchema = z
  .object({
    content: z.string().trim().min(2).max(2000),
  })
  .strict();

export const medicalBlogReportSchema = z
  .object({
    reason: z.enum([
      "misinformation",
      "harmful-content",
      "spam",
      "plagiarism",
      "inappropriate-content",
      "other",
    ]),
    description: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

export const insuranceProviderSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional().default(""),
    logo: z.string().trim().optional().default(""),
    website: z.string().trim().url().optional().or(z.literal("")),
    contactEmail: z.string().trim().email().optional().or(z.literal("")),
    contactPhone: z.string().trim().optional().default(""),
    address: z.string().trim().optional().default(""),
    supportedCountries: z
      .array(z.string().trim().min(2))
      .optional()
      .default(["Kenya"]),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const insurancePlanSchema = z
  .object({
    provider: z.string().regex(/^[0-9a-fA-F]{24}$/),
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(2000).optional().default(""),
    planType: z.enum(["individual", "family", "corporate", "senior"]),
    premiumAmount: z.coerce.number().min(0),
    premiumFrequency: z.enum(["monthly", "quarterly", "annually"]),
    currency: z.string().trim().length(3).optional().default("KES"),
    coverageLimit: z.coerce.number().min(0),
    benefits: z.array(z.string().trim().min(1)).optional().default([]),
    exclusions: z.array(z.string().trim().min(1)).optional().default([]),
    waitingPeriodDays: z.coerce.number().int().min(0).optional().default(0),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const patientInsurancePolicySchema = z
  .object({
    provider: z.string().regex(/^[0-9a-fA-F]{24}$/),
    plan: z.string().regex(/^[0-9a-fA-F]{24}$/),
    policyNumber: z.string().trim().min(2).max(100),
    principalMemberName: z.string().trim().min(2).max(150),
    principalMemberNumber: z.string().trim().max(100).optional().default(""),
    relationshipToPrincipal: z
      .enum(["self", "spouse", "child", "dependent", "other"])
      .optional()
      .default("self"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    notes: z.string().trim().max(1000).optional().default(""),
  })
  .strict()
  .refine((data) => data.endDate > data.startDate, {
    message: "Policy end date must be after the start date.",
    path: ["endDate"],
  });

export const updatePatientInsurancePolicySchema = z
  .object({
    policyNumber: z.string().trim().min(2).max(100).optional(),
    principalMemberName: z.string().trim().min(2).max(150).optional(),
    principalMemberNumber: z.string().trim().max(100).optional(),
    relationshipToPrincipal: z
      .enum(["self", "spouse", "child", "dependent", "other"])
      .optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const reviewPatientInsurancePolicySchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reviewNotes: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

export const createInsurancePolicyRenewalSchema = z
  .object({
    requestedStartDate: z.coerce.date(),
    requestedEndDate: z.coerce.date(),
  })
  .strict()
  .refine((data) => data.requestedEndDate > data.requestedStartDate, {
    message: "Renewal end date must be after the start date.",
    path: ["requestedEndDate"],
  });

export const reviewInsurancePolicyRenewalSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reviewNotes: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

export const createInsuranceClaimSchema = z
  .object({
    policyId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid policy ID."),
    claimType: z.enum([
      "consultation",
      "medication",
      "laboratory",
      "hospitalization",
      "surgery",
      "emergency",
      "other",
    ]),
    description: z.string().trim().min(10).max(2000),
    serviceDate: z.coerce.date(),
    claimedAmount: z.coerce.number().positive(),
    currency: z.string().trim().length(3).optional().default("KES"),
    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

export const reviewInsuranceClaimSchema = z
  .object({
    decision: z.enum(["approve", "partially-approve", "reject"]),
    approvedAmount: z.coerce.number().min(0).optional(),
    reviewNotes: z.string().trim().max(2000).optional().default(""),
  })
  .strict()
  .refine(
    (data) =>
      data.decision !== "partially-approve" ||
      (data.approvedAmount !== undefined && data.approvedAmount > 0),
    {
      message: "A positive approved amount is required for partial approval.",
      path: ["approvedAmount"],
    },
  )
  .refine(
    (data) =>
      data.decision !== "approve" ||
      data.approvedAmount === undefined ||
      data.approvedAmount > 0,
    {
      message: "Approved amount must be positive.",
      path: ["approvedAmount"],
    },
  );

export const createHospitalProfileSchema = z
  .object({
    hospitalName: z.string().trim().min(2).max(200),
    registrationNumber: z.string().trim().min(2).max(100),
    hospitalType: z.enum([
      "public",
      "private",
      "faith-based",
      "ngo",
      "specialized",
      "other",
    ]),
    contactPerson: z.string().trim().min(2).max(150),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+?254|0)?[17]\d{8}$/, "Enter a valid Kenyan phone number."),
    email: z.string().trim().email().toLowerCase(),
    address: z
      .object({
        street: z.string().trim().min(2).max(200),
        city: z.string().trim().min(2).max(100),
        county: z.string().trim().min(2).max(100),
        country: z.string().trim().min(2).max(100).optional().default("Kenya"),
      })
      .strict(),
    website: z.string().trim().max(300).optional().default(""),
    description: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

export const updateHospitalProfileSchema = z
  .object({
    hospitalName: z.string().trim().min(2).max(200).optional(),
    registrationNumber: z.string().trim().min(2).max(100).optional(),
    hospitalType: z
      .enum(["public", "private", "faith-based", "ngo", "specialized", "other"])
      .optional(),
    contactPerson: z.string().trim().min(2).max(150).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+?254|0)?[17]\d{8}$/)
      .optional(),
    email: z.string().trim().email().toLowerCase().optional(),
    address: z
      .object({
        street: z.string().trim().min(2).max(200).optional(),
        city: z.string().trim().min(2).max(100).optional(),
        county: z.string().trim().min(2).max(100).optional(),
        country: z.string().trim().min(2).max(100).optional(),
      })
      .strict()
      .optional(),
    website: z.string().trim().max(300).optional(),
    description: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for an update.",
  });

export const createHospitalProcurementOrderSchema = z
  .object({
    pharmacyId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid pharmacy ID.",
      }),

    departmentId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid hospital department ID.",
      })
      .optional(),

    items: z
      .array(
        z
          .object({
            medicineId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value), {
                message: "Invalid medicine ID.",
              }),

            quantity: z.number().int().min(1).max(100000),
          })
          .strict(),
      )
      .min(1)
      .max(100),

    deliveryAddress: z
      .object({
        recipientName: z.string().trim().min(2).max(150),
        phone: z.string().trim().min(9).max(30),
        street: z.string().trim().min(2).max(200),
        city: z.string().trim().min(2).max(100),
        county: z.string().trim().min(2).max(100),
        country: z.string().trim().min(2).max(100).optional().default("Kenya"),
        deliveryInstructions: z
          .string()
          .trim()
          .max(1000)
          .optional()
          .default(""),
      })
      .strict(),

    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict()
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.medicineId)).size ===
      data.items.length,
    {
      message: "Duplicate medicines are not allowed in one order.",
      path: ["items"],
    },
  );

export const createSupplierProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(200),
  registrationNumber: z.string().trim().min(2).max(100),
  taxIdentificationNumber: z
    .string()
    .trim()
    .max(100)
    .optional()
    .or(z.literal("")),
  contactPerson: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().max(150),
  address: addressSchema.optional(),
  productCategories: z
    .array(z.string().trim().min(1).max(100))
    .max(50)
    .optional(),
  description: z.string().trim().max(2000).optional(),
  website: z.string().trim().max(500).optional(),
  licenseNumber: z.string().trim().max(100).optional(),
});

export const createHospitalRFQSchema = z
  .object({
    departmentId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid hospital department ID.",
      })
      .optional(),

    title: z.string().trim().min(3).max(200),

    description: z.string().trim().max(3000).optional().default(""),

    items: z
      .array(
        z
          .object({
            medicineId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value), {
                message: "Invalid medicine ID.",
              })
              .optional(),

            medicineName: z.string().trim().min(2).max(200),
            genericName: z.string().trim().max(200).optional().default(""),
            brandName: z.string().trim().max(200).optional().default(""),
            strength: z.string().trim().max(100).optional().default(""),
            dosageForm: z.string().trim().max(100).optional().default(""),
            manufacturer: z.string().trim().max(200).optional().default(""),
            packSize: z.string().trim().max(100).optional().default(""),
            quantity: z.number().int().min(1).max(100000),
            specifications: z.string().trim().max(2000).optional().default(""),
          })
          .strict(),
      )
      .min(1)
      .max(100),

    currency: z.string().trim().length(3).optional().default("KES"),

    deliveryAddress: z
      .object({
        street: z.string().trim().max(200).optional().default(""),
        city: z.string().trim().max(100).optional().default(""),
        county: z.string().trim().max(100).optional().default(""),
        country: z.string().trim().max(100).optional().default("Kenya"),
        instructions: z.string().trim().max(1000).optional().default(""),
      })
      .strict()
      .optional(),

    deliveryDeadline: z.coerce.date().optional().nullable(),

    closingAt: z.coerce.date(),

    isOpenInvitation: z.boolean().optional().default(true),

    invitedSuppliers: z
      .array(
        z.string().refine((value) => mongoose.Types.ObjectId.isValid(value)),
      )
      .max(100)
      .optional()
      .default([]),

    invitedPharmacies: z
      .array(
        z.string().refine((value) => mongoose.Types.ObjectId.isValid(value)),
      )
      .max(100)
      .optional()
      .default([]),
  })
  .strict()
  .refine((data) => data.closingAt > new Date(), {
    message: "The quotation closing date must be in the future.",
    path: ["closingAt"],
  })
  .refine(
    (data) =>
      data.isOpenInvitation ||
      data.invitedSuppliers.length > 0 ||
      data.invitedPharmacies.length > 0,
    {
      message: "A private RFQ must invite at least one provider.",
      path: ["invitedSuppliers"],
    },
  )
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.medicineName.toLowerCase()))
        .size === data.items.length,
    {
      message: "Duplicate medicine names are not allowed in one RFQ.",
      path: ["items"],
    },
  );

export const submitHospitalQuotationSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            rfqItemId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value), {
                message: "Invalid RFQ item ID.",
              }),

            availableQuantity: z.number().int().min(0).max(100000),
            unitPrice: z.number().min(0).max(1000000000),
            brandName: z.string().trim().max(200).optional().default(""),
            manufacturer: z.string().trim().max(200).optional().default(""),
            notes: z.string().trim().max(1000).optional().default(""),
          })
          .strict(),
      )
      .min(1)
      .max(100),

    deliveryFee: z.number().min(0).max(100000000).optional().default(0),

    estimatedDeliveryDate: z.coerce.date().optional().nullable(),

    validUntil: z.coerce.date(),

    paymentTerms: z.string().trim().max(1000).optional().default(""),

    deliveryTerms: z.string().trim().max(1000).optional().default(""),

    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict()
  .refine((data) => data.validUntil > new Date(), {
    message: "Quotation validity must extend into the future.",
    path: ["validUntil"],
  })
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.rfqItemId)).size ===
      data.items.length,
    {
      message: "Duplicate RFQ items are not allowed in one quotation.",
      path: ["items"],
    },
  );

export const createHospitalProcurementBudgetSchema = z
  .object({
    departmentId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid hospital department ID.",
      })
      .optional(),

    budgetName: z.string().trim().min(3).max(150),

    budgetType: z.enum(["monthly", "quarterly", "annual", "custom"]),

    allocatedAmount: z.number().positive().max(100000000000),

    currency: z.string().trim().length(3).default("KES"),

    approvalThreshold: z.number().min(0).max(100000000000).default(0),

    periodStart: z.coerce.date(),

    periodEnd: z.coerce.date(),

    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict()
  .refine((data) => data.periodEnd > data.periodStart, {
    message: "Budget end date must be after its start date.",
    path: ["periodEnd"],
  })
  .refine((data) => data.approvalThreshold <= data.allocatedAmount, {
    message: "Approval threshold cannot exceed the allocated budget.",
    path: ["approvalThreshold"],
  });

export const updateHospitalProcurementBudgetSchema = z
  .object({
    budgetName: z.string().trim().min(3).max(150).optional(),

    allocatedAmount: z.number().positive().max(100000000000).optional(),

    approvalThreshold: z.number().min(0).max(100000000000).optional(),

    periodEnd: z.coerce.date().optional(),

    notes: z.string().trim().max(2000).optional(),

    status: z.enum(["active", "closed"]).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one budget field to update.",
  });

// CREATE HOSPITAL INVENTORY ITEM
export const createHospitalInventorySchema = z
  .object({
    departmentId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid hospital department ID.",
      })
      .optional(),

    itemName: z.string().trim().min(2).max(200),

    genericName: z.string().trim().max(200).optional().default(""),

    brandName: z.string().trim().max(150).optional().default(""),

    category: z.string().trim().min(2).max(100),

    sku: z.string().trim().max(100).optional().default(""),

    unit: z.string().trim().min(1).max(50),

    quantityOnHand: z.number().min(0).max(100000000),

    lowStockThreshold: z.number().int().min(0).max(1000000).default(10),

    reorderQuantity: z.number().int().positive().max(1000000).default(20),

    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

// UPDATE HOSPITAL INVENTORY ITEM DETAILS
export const updateHospitalInventorySchema = z
  .object({
    itemName: z.string().trim().min(2).max(200).optional(),

    genericName: z.string().trim().max(200).optional(),

    brandName: z.string().trim().max(150).optional(),

    category: z.string().trim().min(2).max(100).optional(),

    sku: z.string().trim().max(100).optional(),

    unit: z.string().trim().min(1).max(50).optional(),

    lowStockThreshold: z.number().int().min(0).max(1000000).optional(),

    reorderQuantity: z.number().int().positive().max(1000000).optional(),

    isActive: z.boolean().optional(),

    notes: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one inventory field to update.",
  });

// RECORD HOSPITAL INVENTORY MOVEMENT
export const createHospitalInventoryMovementSchema = z
  .object({
    movementType: z.enum([
      "stock-in",
      "stock-out",
      "adjustment",
      "expired",
      "damaged",
    ]),

    quantity: z.number().positive().max(100000000),

    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

const validEquipmentId = (value) => mongoose.Types.ObjectId.isValid(value);

// CREATE MEDICAL EQUIPMENT
export const createMedicalEquipmentSchema = z
  .object({
    equipmentName: z.string().trim().min(2).max(200),

    category: z.string().trim().min(2).max(150),

    description: z.string().trim().min(10).max(3000),

    brand: z.string().trim().max(150).optional().default(""),

    modelNumber: z.string().trim().max(150).optional().default(""),

    manufacturer: z.string().trim().max(200).optional().default(""),

    specifications: z.record(z.string().trim().max(500)).optional().default({}),

    condition: z.enum(["new", "refurbished", "used"]).optional().default("new"),

    price: z.number().min(0).max(100000000000),

    currency: z.string().trim().length(3).optional().default("KES"),

    stockQuantity: z.number().int().min(0).max(1000000),

    warrantyMonths: z.number().int().min(0).max(600).optional().default(0),

    requiresInstallation: z.boolean().optional().default(false),

    installationCost: z.number().min(0).max(100000000000).optional().default(0),

    image: z.string().trim().max(1000).optional().default(""),

    imagePublicId: z.string().trim().max(300).optional().default(""),

    productImages: z
      .array(z.string().trim().max(1000))
      .max(10)
      .optional()
      .default([]),
  })
  .strict();

// UPDATE MEDICAL EQUIPMENT
export const updateMedicalEquipmentSchema = z
  .object({
    equipmentName: z.string().trim().min(2).max(200).optional(),

    category: z.string().trim().min(2).max(150).optional(),

    description: z.string().trim().min(10).max(3000).optional(),

    brand: z.string().trim().max(150).optional(),

    modelNumber: z.string().trim().max(150).optional(),

    manufacturer: z.string().trim().max(200).optional(),

    specifications: z.record(z.string().trim().max(500)).optional(),

    condition: z.enum(["new", "refurbished", "used"]).optional(),

    price: z.number().min(0).max(100000000000).optional(),

    currency: z.string().trim().length(3).optional(),

    stockQuantity: z.number().int().min(0).max(1000000).optional(),

    warrantyMonths: z.number().int().min(0).max(600).optional(),

    requiresInstallation: z.boolean().optional(),

    installationCost: z.number().min(0).max(100000000000).optional(),

    image: z.string().trim().max(1000).optional(),

    imagePublicId: z.string().trim().max(300).optional(),

    productImages: z.array(z.string().trim().max(1000)).max(10).optional(),

    isAvailable: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one equipment field to update.",
  });

// APPROVE OR REJECT MEDICAL EQUIPMENT
export const reviewMedicalEquipmentSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),

    notes: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

// PUBLIC EQUIPMENT CATALOG FILTERS
export const medicalEquipmentQuerySchema = z
  .object({
    category: z.string().trim().max(150).optional(),

    brand: z.string().trim().max(150).optional(),

    condition: z.enum(["new", "refurbished", "used"]).optional(),

    minPrice: z.coerce.number().min(0).optional(),

    maxPrice: z.coerce.number().min(0).optional(),

    search: z.string().trim().max(200).optional(),

    page: z.coerce.number().int().positive().default(1),

    limit: z.coerce.number().int().positive().max(100).default(20),

    sortBy: z
      .enum(["price", "createdAt", "equipmentName"])
      .default("createdAt"),

    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict()
  .refine(
    (data) =>
      data.minPrice === undefined ||
      data.maxPrice === undefined ||
      data.maxPrice >= data.minPrice,
    {
      message: "Maximum price cannot be lower than minimum price.",
      path: ["maxPrice"],
    },
  );

// CREATE HOSPITAL MEDICAL EQUIPMENT ORDER
export const createMedicalEquipmentOrderSchema = z
  .object({
    departmentId: z
      .string()
      .refine((value) => mongoose.Types.ObjectId.isValid(value), {
        message: "Invalid hospital department ID.",
      })
      .optional(),

    items: z
      .array(
        z
          .object({
            equipmentId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value), {
                message: "Invalid medical equipment ID.",
              }),

            quantity: z.number().int().min(1).max(10000),
          })
          .strict(),
      )
      .min(1)
      .max(100),

    deliveryFee: z.number().min(0).max(100000000).optional().default(0),

    deliveryAddress: z.string().trim().min(5).max(1000),

    notes: z.string().trim().max(2000).optional().default(""),
  })
  .strict()
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.equipmentId)).size ===
      data.items.length,
    {
      message: "Duplicate equipment items are not allowed in one order.",
      path: ["items"],
    },
  );

export const updateMedicalEquipmentOrderProgressSchema = z
  .object({
    status: z.enum([
      "processing",
      "ready-for-dispatch",
      "dispatched",
      "delivered",
    ]),

    trackingNumber: z.string().trim().max(200).optional(),

    trackingNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const cancelMedicalEquipmentOrderSchema = z
  .object({
    cancellationReason: z.string().trim().min(3).max(1000),
  })
  .strict();

export const reviewMedicalEquipmentOrderApprovalSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),

    notes: z.string().trim().max(1000).optional().default(""),
  })
  .strict();

// CREATE MEDICAL EQUIPMENT MAINTENANCE REQUEST
export const createMedicalEquipmentMaintenanceSchema = z
  .object({
    equipmentId: z
      .string()
      .refine(validEquipmentId, "Invalid medical equipment ID."),

    orderId: z.string().refine(validEquipmentId, "Invalid equipment order ID."),

    departmentId: z
      .string()
      .refine(validEquipmentId, "Invalid hospital department ID.")
      .optional(),

    maintenanceType: z.enum([
      "preventive",
      "corrective",
      "emergency-repair",
      "inspection",
      "calibration",
    ]),

    priority: z
      .enum(["low", "medium", "high", "critical"])
      .optional()
      .default("medium"),

    issueTitle: z.string().trim().min(3).max(200),

    issueDescription: z.string().trim().min(5).max(3000),

    scheduledDate: z.coerce.date().optional().nullable(),

    notes: z.string().trim().max(3000).optional().default(""),
  })
  .strict();

// UPDATE MAINTENANCE SCHEDULE
export const updateMedicalEquipmentMaintenanceScheduleSchema = z
  .object({
    scheduledDate: z.coerce.date(),

    notes: z.string().trim().max(3000).optional(),
  })
  .strict();

// ASSIGN OR REASSIGN MAINTENANCE TECHNICIAN
export const assignMedicalEquipmentTechnicianSchema = z
  .object({
    technicianId: z
      .string()
      .refine(validEquipmentId, "Invalid hospital technician ID."),

    notes: z.string().trim().max(3000).optional().default(""),
  })
  .strict();

// UPDATE MAINTENANCE STATUS
export const updateMedicalEquipmentMaintenanceStatusSchema = z
  .object({
    status: z.enum(["in-progress", "awaiting-parts", "completed", "cancelled"]),

    workPerformed: z.string().trim().max(5000).optional(),

    cancellationReason: z.string().trim().max(1000).optional(),

    notes: z.string().trim().max(3000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === "completed" && !data.workPerformed?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["workPerformed"],
        message: "Work performed is required when completing maintenance.",
      });
    }

    if (data.status === "cancelled" && !data.cancellationReason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cancellationReason"],
        message: "A cancellation reason is required.",
      });
    }
  });

// UPDATE MAINTENANCE REPAIR COSTS

export const updateMedicalEquipmentMaintenanceCostSchema = z
  .object({
    laborCost: z.number().min(0).max(100000000000),

    additionalCost: z.number().min(0).max(100000000000).optional().default(0),

    partsUsed: z
      .array(
        z
          .object({
            partName: z.string().trim().min(2).max(200),

            quantity: z.number().int().min(1).max(100000),

            unitCost: z.number().min(0).max(100000000000),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict();

// MAINTENANCE RECORD QUERY FILTERS
export const medicalEquipmentMaintenanceQuerySchema = z
  .object({
    equipmentId: z
      .string()
      .refine(validEquipmentId, "Invalid medical equipment ID.")
      .optional(),

    departmentId: z
      .string()
      .refine(validEquipmentId, "Invalid hospital department ID.")
      .optional(),

    status: z
      .enum([
        "scheduled",
        "reported",
        "assigned",
        "in-progress",
        "awaiting-parts",
        "completed",
        "cancelled",
      ])
      .optional(),

    maintenanceType: z
      .enum([
        "preventive",
        "corrective",
        "emergency-repair",
        "inspection",
        "calibration",
      ])
      .optional(),

    priority: z.enum(["low", "medium", "high", "critical"]).optional(),

    startDate: z.coerce.date().optional(),

    endDate: z.coerce.date().optional(),

    page: z.coerce.number().int().positive().default(1),

    limit: z.coerce.number().int().positive().max(100).default(20),

    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict()
  .refine(
    (data) =>
      !data.startDate || !data.endDate || data.endDate >= data.startDate,
    {
      message: "End date cannot be earlier than start date.",
      path: ["endDate"],
    },
  );
