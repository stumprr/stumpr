import { createAuth } from "@stumpr/auth";
import { createDb } from "@stumpr/db";

import { ENV, desktopOrigins } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db, desktopOrigins);
