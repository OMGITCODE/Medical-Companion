import Link from "next/link";
import { IvrPinForm } from "@/components/ivr-pin-form";
import { CallMeButton } from "@/components/call-me-button";
import { missingCallSettings } from "@/lib/voice-agent/outbound";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { DeleteProfileButton } from "@/components/delete-profile-button";
import { ProfileForm } from "@/components/profile-form";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { deleteProfileAction, updateProfileAction } from "../../actions";

export default async function ProfileSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireSessionUser();
  const profile = await db.profile.findFirst({ where: { id, ownerId: user.id } });
  if (!profile) notFound();

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Button asChild variant="ghost" size="xl" className="self-start">
        <Link href={`/profiles/${profile.id}`}>
          <ArrowLeft aria-hidden />
          Back to {profile.name}
        </Link>
      </Button>
      <h1 className="text-3xl font-semibold">{profile.name}: settings</h1>
      <ProfileForm
        action={updateProfileAction.bind(null, profile.id)}
        defaults={profile}
        submitLabel="Save changes"
      />
      <IvrPinForm profileId={profile.id} />
      {missingCallSettings().length === 0 ? <CallMeButton profileId={profile.id} /> : (
        <section className="flex flex-col gap-2 rounded-lg border p-5">
          <h2 className="text-xl font-semibold">Phone assistant</h2>
          <p>Calls are not set up yet. Missing server settings: {missingCallSettings().join(", ")}.</p>
        </section>
      )}
      <section className="mt-6 flex flex-col gap-3 rounded-lg border border-destructive/40 p-5">
        <h2 className="text-xl font-semibold">Delete this profile</h2>
        <p className="text-base text-muted-foreground">
          This removes {profile.name}&apos;s medicines, dose history, alerts and chats. It
          can&apos;t be undone.
        </p>
        <DeleteProfileButton name={profile.name} action={deleteProfileAction.bind(null, profile.id)} />
      </section>
    </div>
  );
}
