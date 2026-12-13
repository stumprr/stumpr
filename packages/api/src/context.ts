import type { Session } from "@stumpr/auth";
import type { Database } from "@stumpr/db";

export type Context = {
	session: Session | null;
	db: Database;
};
