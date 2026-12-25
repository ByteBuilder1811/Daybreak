import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/server/auth";
import { signUpAction } from "@/server/actions";
import { Field, Form, Submit } from "@/components/form";

export const metadata = { title: "Create account" };

export default async function Signup() {
  if (await getUser()) redirect("/");
  return (
    <>
      <h1 className="text-[2rem] font-semibold leading-tight tracking-[-0.02em]">Know what you can spend today</h1>
      <p className="mb-8 mt-2 text-ink-2">After rent, bills and savings are taken care of. You enter the numbers yourself, and we never ask for a bank password.</p>
      <Form action={signUpAction}>
        <Field label="Email" name="email"><input name="email" type="email" autoComplete="email" required className="input" /></Field>
        <Field label="Password" name="password" hint="At least 10 characters"><input name="password" type="password" autoComplete="new-password" required minLength={10} className="input" /></Field>
        <Submit className="w-full">Create account</Submit>
      </Form>
      <p className="mt-6 text-ink-2">Already have an account? <Link href="/login" className="link">Sign in</Link></p>
    </>
  );
}
