import type { Metadata } from "next";
import SharedView from "@/components/SharedView";

export const metadata: Metadata = {
  title: "A shared tool",
  description: "A tool someone built with LogueBio Create. It travels inside the link and runs on your device.",
};

export default function ViewPage() {
  return <SharedView />;
}
