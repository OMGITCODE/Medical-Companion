import { EMPTY_PROFILE, ProfileForm } from "@/components/profile-form";
import { createProfileAction } from "../actions";

export default function NewProfilePage() {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-3xl font-semibold">Add a person</h1>
        <p className="text-lg text-muted-foreground">
          Their conditions and allergies help the assistant flag risky foods and medicines.
        </p>
      </div>
      <ProfileForm action={createProfileAction} defaults={EMPTY_PROFILE} submitLabel="Create profile" />
    </div>
  );
}
