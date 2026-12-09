import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { RegisterHostForm } from "@/components/host/register-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { routing } from "@/i18n/routing";
import { requireUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import {
  decryptAccountNumber,
  getAccountEncKey,
  maskAccountNumber,
} from "@/server/crypto/account-number";

export default async function HostRegisterPage({ params }: PageProps<"/[locale]/host/register">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("hostRegister");

  return (
    <main className="flex flex-1 items-start justify-center p-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">{t("title")}</h1>
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
        </CardHeader>
        <CardContent>
          <Suspense>
            <RegisterContent />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function RegisterContent() {
  const user = await requireUser();
  const profile = await prisma.hostProfile.findUnique({ where: { userId: user.id } });
  const masked = profile?.accountNumberEnc
    ? maskAccountNumber(decryptAccountNumber(profile.accountNumberEnc, getAccountEncKey()))
    : "";
  return (
    <RegisterHostForm
      isHost={user.isHost}
      defaults={{
        phone: profile?.phone ?? "",
        bankName: profile?.bankName ?? "",
        accountNumberMasked: masked,
        accountHolder: profile?.accountHolder ?? "",
      }}
    />
  );
}
