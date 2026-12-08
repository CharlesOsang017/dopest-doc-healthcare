import dotenv from "dotenv";
import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import connectToDB from "./config/db.js";

dotenv.config();

const port = process.env.PORT || 5000;

// Create the HTTP server.
const httpServer = createServer(app);

// Initialize Socket.IO.
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "*",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Make Socket.IO accessible throughout the application.
app.set("io", io);

io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  socket.on("disconnect", () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

const startServer = async () => {
  try {
    await connectToDB();

    httpServer.listen(port, () => {
      console.log(`The server is running on port ${port}`);
      console.log("Socket.IO server is ready.");
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
};

startServer();
