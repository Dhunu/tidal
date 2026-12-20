import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { cloudRepo } from "@/lib/cloud/repo";
import { currentUser } from "@/lib/cloud/session";
import { AuthError, organisationsOf, updateName } from "@/lib/cloud/service";

/** The signed-in person and their organisation, for the app shell and the profile page. */
export async function GET() {
  try {
    const me = await currentUser();
    if (!me) throw new AuthError("Log in first.", 401);
    const organisations = await organisationsOf(await cloudRepo(), me.userId);
    return NextResponse.json({
      name: me.name, email: me.email, orgId: me.orgId, orgName: me.orgName, orgKind: me.orgKind,
      role: me.role, roleName: me.roleName, permissions: me.permissions, superAdmin: me.superAdmin, organisations,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const me = await currentUser();
    if (!me) throw new AuthError("Log in first.", 401);
    await updateName(await cloudRepo(), me, await readJson(request));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
