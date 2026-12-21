import {
  createHospitalProcurementBudget,
  getHospitalProcurementBudgets,
  updateHospitalProcurementBudget,
} from "../services/hospitalProcurementBudget.service.js";

const handleBudgetError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message:
      error.message || "An unexpected procurement budget error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

export const createHospitalProcurementBudgetController = async (req, res) => {
  try {
    const budget = await createHospitalProcurementBudget({
      user: req.user,
      budgetData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Procurement budget created successfully.",
      budget,
    });
  } catch (error) {
    return handleBudgetError(error, res, "Create hospital procurement budget");
  }
};

export const getHospitalProcurementBudgetsController = async (req, res) => {
  try {
    const budgets = await getHospitalProcurementBudgets({
      user: req.user,
      status: req.query.status,
      departmentId: req.query.departmentId,
    });

    return res.status(200).json({
      success: true,
      count: budgets.length,
      budgets,
    });
  } catch (error) {
    return handleBudgetError(error, res, "Get hospital procurement budgets");
  }
};

export const updateHospitalProcurementBudgetController = async (req, res) => {
  try {
    const budget = await updateHospitalProcurementBudget({
      user: req.user,
      budgetId: req.params.budgetId,
      updateData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Procurement budget updated successfully.",
      budget,
    });
  } catch (error) {
    return handleBudgetError(error, res, "Update hospital procurement budget");
  }
};
