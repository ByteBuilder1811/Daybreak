import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { signInAction } from "@/server/actions";
import { Field, Form, Submit } from "@/components/form";

export const metadata = { title: "Sign in" };

export default async function Login() {
  if (await getUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <p className="font-display text-3xl text-lime">Daybreak</p>
      <h1 className="mt-6 text-2xl font-semibold">Welcome back</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Sign in to see what you can safely spend today.</p>
      <div className="card">
        <Form action={signInAction}>
          <Field label="Email" name="email"><input id="email" name="email" type="email" autoComplete="email" required className="input" /></Field>
          <Field label="Password" name="password"><input id="password" name="password" type="password" autoComplete="current-password" required className="input" /></Field>
          <Submit>Sign in</Submit>
        </Form>
      </div>
      <p className="mt-4 text-sm text-muted">New here? <Link href="/signup" className="text-lime underline">Create an account</Link></p>
    </main>
  );
}
