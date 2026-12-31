import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { landingPathFor } from "@/lib/permissions";

export default async function HomePage() {
  await connection();
  const user = await getSessionUser();
  redirect(user ? landingPathFor(user) : "/login");
}
