import type { Context as ApiContext } from "@stumpr/api/context";
import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";

import { db, auth } from "./services";

type CreateContextOptions = {
	req: Request;
};

export async function createContext(opts: CreateContextOptions): Promise<ApiContext> {
	const session = await auth.api.getSession({
		headers: fromNodeHeaders(opts.req.headers),
	});

	return { db, session };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
