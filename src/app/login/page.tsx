import Link from "next/link";
import { AuthCard, AuthForm } from "@/components/auth/auth-form";

export default function LoginPage() {
  return (
    <AuthCard title="Log in" footer={<>No account? <Link href="/signup" className="underline">Create an organisation</Link></>}>
      <AuthForm
        endpoint="/api/auth/login"
        submitLabel="Log in"
        redirectTo="/"
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]}
      />
    </AuthCard>
  );
}
