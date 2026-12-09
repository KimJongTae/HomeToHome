import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AccountForm } from "@/components/auth/account-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { routing } from "@/i18n/routing";
import { requireUser } from "@/server/auth/session";

export default async function AccountPage({ params }: PageProps<"/[locale]/account">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("account");

  return (
    <main className="flex flex-1 items-start justify-center p-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">{t("title")}</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense>
            <AccountContent />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function AccountContent() {
  const user = await requireUser();
  return <AccountForm email={user.email} name={user.name ?? ""} locale={user.locale} />;
}
