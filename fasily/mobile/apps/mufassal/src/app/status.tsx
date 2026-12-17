import { Status } from "@fasily/applicant";
import { config } from "../config";

export default function Screen() {
  return <Status config={config} />;
}
