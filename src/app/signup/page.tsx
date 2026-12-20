import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-form";
import { SignUpForm } from "@/components/auth/signup-form";

export default function SignUpPage() {
  return (
    <AuthCard title="Create your account" footer={<>Already have an account? <Link href="/login" className="underline">Log in</Link></>}>
      <SignUpForm />
    </AuthCard>
  );
}
