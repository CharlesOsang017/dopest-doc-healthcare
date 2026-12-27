import jwt from "jsonwebtoken";
import User from "../models/user.model.js";

export const socketAuth = async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error("Authentication required."));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.id);

    if (!user) {
      return next(new Error("User account no longer exists."));
    }

    if (decoded.tokenVersion !== user.tokenVersion) {
      return next(new Error("Your session is no longer valid."));
    }

    if (!user.isActive) {
      return next(new Error("Your account has been deactivated."));
    }

    const supportedRoles = ["doctor", "patient", "courier"];

    if (!supportedRoles.includes(user.role)) {
      return next(
        new Error(
          "Your account is not authorized to establish this connection.",
        ),
      );
    }

    socket.user = user;

    next();
  } catch (error) {
    console.error("Socket authentication error:", error.message);

    return next(new Error("Invalid or expired authentication token."));
  }
};
