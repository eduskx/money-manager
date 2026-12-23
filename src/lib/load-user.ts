import { cache } from "react";

import { prisma } from "@/lib/prisma";

/**
 * A user row, read once per request. Own file because both auth.ts (is this
 * session still valid?) and user.ts (who is signed in?) need it, and user.ts
 * imports auth.ts.
 */
export const loadUser = cache((id: string) =>
  prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      palette: true,
      freeAmountPeriod: true,
      isGuest: true,
      createdAt: true,
      sessionVersion: true,
    },
  }),
);
