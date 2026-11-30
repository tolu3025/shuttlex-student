import { createFileRoute } from "@tanstack/react-router";
import { StudentHome } from "@/components/student/home";
import { pageHead } from "@/lib/student/model";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "Order a Ride",
      "Order campus bike rides around UNIOSUN and track your rider live.",
    ),
  component: StudentHome,
});
