import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { createRoomAction } from "@/app/[locale]/host/actions";
import { RoomForm } from "@/components/host/room-form";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { requireHostPage } from "@/server/host/require-host-page";
import { ListingError } from "@/server/listings/errors";
import { getHostProperty } from "@/server/listings/property-service";

export default function NewRoomPage({ params }: PageProps<"/[locale]/host/properties/[id]/rooms/new">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-8">
      <Suspense>
        <NewRoomContent params={params} />
      </Suspense>
    </main>
  );
}

async function NewRoomContent({
  params,
}: {
  params: PageProps<"/[locale]/host/properties/[id]/rooms/new">["params"];
}) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const { hostProfileId } = await requireHostPage(locale);
  const t = await getTranslations({ locale, namespace: "host.room" });
  try {
    await getHostProperty(prisma, hostProfileId, id);
  } catch (e) {
    if (e instanceof ListingError) notFound();
    throw e;
  }
  return (
    <>
      <Link href={`/host/properties/${id}`} className="text-sm underline">{t("backToProperty")}</Link>
      <h1 className="text-xl font-semibold">{t("newTitle")}</h1>
      <RoomForm action={createRoomAction.bind(null, id)} />
    </>
  );
}
