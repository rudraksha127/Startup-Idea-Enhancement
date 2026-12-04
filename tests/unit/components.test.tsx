import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { LeadStageBadge } from "@/features/leads/components/lead-stage";
import { ScoreRing } from "@/features/lead-intelligence/components/score-ring";
import { MetricCards } from "@/features/dashboard/components/metric-cards";
import { LiveInteractiveMap } from "@/components/maps/LiveInteractiveMap";

describe("UI Components", () => {
  it("renders LeadStageBadge with the stage's style", () => {
    const { container } = render(<LeadStageBadge stage="Meeting" />);
    expect(screen.getByText("Meeting")).toBeDefined();
    expect((container.firstChild as HTMLElement).className).toContain("violet");
  });

  it("renders ScoreRing with percentage and label", () => {
    render(<ScoreRing label="SEO Score" score={75} />);
    expect(screen.getByText("SEO Score")).toBeDefined();
    expect(screen.getByText("75%")).toBeDefined();
  });

  it("renders MetricCards with all four dashboard indicators and only a real trend", () => {
    const metrics = {
      totalLeads: 1248,
      activePipeline: 342,
      meetingOrLater: 156,
      won: 12,
      activeClients: 48,
      leadsThisMonth: 40,
      leadsTrend: "+18%",
    };

    const { rerender } = render(<MetricCards metrics={metrics} />);
    expect(screen.getByText("Total leads")).toBeDefined();
    expect(screen.getByText("1,248")).toBeDefined();
    expect(screen.getByText("Active pipeline")).toBeDefined();
    expect(screen.getByText("342")).toBeDefined();
    expect(screen.getByText("Meeting or later")).toBeDefined();
    expect(screen.getByText("Active clients")).toBeDefined();
    expect(screen.getByText("48")).toBeDefined();
    expect(screen.getByText("+18%")).toBeDefined();

    // No previous period: no trend badge is invented.
    rerender(<MetricCards metrics={{ ...metrics, leadsTrend: null }} />);
    expect(screen.queryByText("+18%")).toBeNull();
  });

  it("renders LiveInteractiveMap with projected geocoordinate pins and live tile attribution", () => {
    const samplePins = [
      {
        id: "pin-1",
        name: "Spice Junction",
        category: "Restaurant",
        rating: 4.6,
        address: "Vijay Nagar, Indore, MP",
        opportunityScore: 8.2,
        location: { lat: 22.7533, lng: 75.8937 },
      },
    ];

    render(
      <LiveInteractiveMap
        businesses={samplePins}
        selectedBusiness={samplePins[0]}
        city="Indore, Madhya Pradesh"
        mapMode="map"
        onMapModeChange={() => {}}
        searchInArea={true}
        onToggleSearchInArea={() => {}}
        onSelectBusiness={() => {}}
        onDrawAreaClick={() => {}}
      />
    );

    expect(screen.getByTestId("live-slippy-map")).toBeDefined();
    expect(screen.getByText("Spice Junction")).toBeDefined();
    expect(screen.getByText(/Live Map Tiles/i)).toBeDefined();
  });
});

