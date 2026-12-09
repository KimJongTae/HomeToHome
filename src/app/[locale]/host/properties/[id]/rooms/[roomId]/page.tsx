import { Suspense } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { updateRoomAction } from "@/app/[locale]/host/actions";
import { BlockList } from "@/components/host/block-list";
import { PhotoUploader } from "@/components/host/photo-uploader";
import { RoomActiveToggle } from "@/components/host/room-active-toggle";
import { RoomForm } from "@/components/host/room-form";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { prisma } from "@/server/db";
import { requireHostPage } from "@/server/host/require-host-page";
import { ListingError } from "@/server/listings/errors";
import { getHostProperty, MAX_ROOM_PHOTOS } from "@/server/listings/property-service";

type Params = PageProps<"/[locale]/host/properties/[id]/rooms/[roomId]">["params"];

export default function RoomPage({ params }: { params: Params }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-8">
      <Suspense>
        <RoomContent params={params} />
      </Suspense>
    </main>
  );
}

async function RoomContent({ params }: { params: Params }) {
  const { locale, id, roomId } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const { hostProfileId } = await requireHostPage(locale);
  const t = await getTranslations({ locale, namespace: "host.room" });

  let property;
  try {
    property = await getHostProperty(prisma, hostProfileId, id);
  } catch (e) {
    if (e instanceof ListingError) notFound();
    throw e;
  }
  const room = property.rooms.find((r) => r.id === roomId);
  if (!room) notFound();

  return (
    <>
      <Link href={`/host/properties/${id}`} className="text-sm underline">{t("backToProperty")}</Link>
      <h1 className="text-xl font-semibold">{room.name}</h1>
      <RoomActiveToggle roomId={room.id} active={room.status === "ACTIVE"} />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("detailsHeading")}</h2>
        <RoomForm
          action={updateRoomAction.bind(null, room.id)}
          defaults={{
            name: room.name,
            type: room.type,
            monthlyRentKrw: String(room.monthlyRentKrw),
            depositKrw: String(room.depositKrw),
            availableFrom: room.availableFrom,
            maxOccupants: String(room.maxOccupants),
          }}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("photosHeading")}</h2>
        <PhotoUploader target={{ roomId: room.id }} initial={room.photos} max={MAX_ROOM_PHOTOS} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("blocksHeading")}</h2>
        <BlockList roomId={room.id} blocks={room.blocks} />
      </section>
    </>
  );
}
