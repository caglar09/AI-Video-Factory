import { CONNECTIONS_HREF } from "../../lib/routes";
import { redirect } from "next/navigation";

export default function SettingsIndexPage() {
  redirect(CONNECTIONS_HREF);
}
