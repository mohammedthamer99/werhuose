import type { SessionUser } from "@/types/domain";

export const SESSION_REQUIRED_MESSAGE = "يجب تسجيل الدخول للمتابعة";

export function assertSessionUser(
  user: SessionUser | null | undefined,
): SessionUser {
  if (!user) throw new Error(SESSION_REQUIRED_MESSAGE);
  return user;
}
