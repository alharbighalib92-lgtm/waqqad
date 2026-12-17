import { SignIn } from "@fasily/applicant";
import { config } from "../config";

export default function Screen() {
  return <SignIn config={config} />;
}
