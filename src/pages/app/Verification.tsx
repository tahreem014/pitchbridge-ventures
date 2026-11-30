import { Navigate, useSearchParams } from "react-router-dom";
import { profileLink, safeAppPath } from "@/lib/profileCompletion";

// Identity verification is now section 4 of the entrepreneur profile form (/app/profile). This address is kept
// because older notifications and links point to it.
const Verification = () => {
  const [params] = useSearchParams();
  const next = safeAppPath(params.get("next")) ?? undefined;
  return <Navigate to={profileLink(["identity"], next)} replace />;
};

export default Verification;
