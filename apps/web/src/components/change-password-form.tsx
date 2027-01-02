"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { changePasswordSchema, type ChangePasswordInput } from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const FIELDS = [
  { name: "currentPassword", label: "Current password", autoComplete: "current-password" },
  {
    name: "newPassword",
    label: "New password (8 to 128 characters)",
    autoComplete: "new-password",
  },
] as const;

export function ChangePasswordForm({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const [changed, setChanged] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "" },
  });

  async function onSubmit(data: ChangePasswordInput) {
    setChanged(false);
    try {
      await fetchApi("/auth/change-password", { method: "POST", body: JSON.stringify(data) });
      reset();
      setChanged(true);
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
    } catch (err) {
      const detail = err instanceof ApiError ? err.details?.[0] : undefined;
      const field = FIELDS.find(({ name }) => name === detail?.path)?.name;
      if (field && detail) setError(field, { message: detail.message });
      else {
        const message = err instanceof ApiError ? err.message : "Could not change the password";
        setError("root", { message });
      }
    }
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>This also signs out your other devices.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="max-w-sm space-y-3" noValidate>
          {/* Tells password managers which account this is. */}
          <input type="text" autoComplete="username" value={email} readOnly hidden />
          {FIELDS.map(({ name, label, autoComplete }) => (
            <div key={name} className="space-y-1.5">
              <Label htmlFor={name}>{label}</Label>
              <Input
                id={name}
                type="password"
                autoComplete={autoComplete}
                aria-invalid={Boolean(errors[name])}
                aria-describedby={errors[name] ? `${name}-error` : undefined}
                {...register(name)}
              />
              {errors[name] && (
                <p id={`${name}-error`} role="alert" className="text-sm text-destructive">
                  {errors[name].message}
                </p>
              )}
            </div>
          ))}
          {errors.root && (
            <p role="alert" className="text-sm text-destructive">
              {errors.root.message}
            </p>
          )}
          {changed && (
            <p role="status" className="text-sm">
              Password changed. Your other devices were signed out.
            </p>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Changing..." : "Change password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
