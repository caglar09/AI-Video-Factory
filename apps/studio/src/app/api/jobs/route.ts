import { listRunningJobs } from "../../../lib/server";

/** Çalışan Studio işleri (sayfa yenilense de görünür). */
export async function GET() {
  return Response.json({ jobs: listRunningJobs() });
}
