import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { signUpAction } from "@/server/actions";
import { Field, Form, Submit } from "@/components/form";

export const metadata = { title: "Create account" };

export default async function Signup() {
  if (await getUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <p className="font-display text-3xl text-lime">Daybreak</p>
      <h1 className="mt-6 text-2xl font-semibold">Know what you can safely spend today</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Create an account. You enter your own numbers — no bank passwords, ever.</p>
      <div className="card">
        <Form action={signUpAction}>
          <Field label="Email" name="email"><input id="email" name="email" type="email" autoComplete="email" required className="input" /></Field>
          <Field label="Password" name="password" hint="At least 10 characters."><input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} className="input" /></Field>
          <Submit>Create account</Submit>
        </Form>
      </div>
      <p className="mt-4 text-sm text-muted">Already have an account? <Link href="/login" className="text-lime underline">Sign in</Link></p>
    </main>
  );
}
