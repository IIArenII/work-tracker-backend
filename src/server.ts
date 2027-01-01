import "dotenv/config"; // First: the modules below read environment variables
import app from "./app";
import connectDB from "./config/db";
import { getJwtSecret } from "./config/env";

getJwtSecret(); // Stop at start if the secret is missing or weak

connectDB();

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
