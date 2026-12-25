import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { signInAction } from "@/server/actions";
import { Field, Form, Submit } from "@/components/form";

export const metadata = { title: "Sign in" };

export default async function Login() {
  if (await getUser()) redirect("/");
  return (
    <>
      <h1 className="text-[2rem] font-semibold leading-tight tracking-[-0.02em]">Sign in</h1>
      <p className="mb-8 mt-2 text-ink-2">See what’s safe to spend today</p>
      <Form action={signInAction}>
        <Field label="Email" name="email"><input name="email" type="email" autoComplete="email" required className="input" /></Field>
        <Field label="Password" name="password"><input name="password" type="password" autoComplete="current-password" required className="input" /></Field>
        <Submit className="w-full">Sign in</Submit>
      </Form>
      <p className="mt-6 text-ink-2">New here? <Link href="/signup" className="link">Create an account</Link></p>
    </>
  );
}
