import { LeadsRepository } from "../../repositories/leads.repository.js";
import { CampaignsRepository } from "../../repositories/campaigns.repository.js";
import { ClientsRepository } from "../../repositories/clients.repository.js";

export class AnalyticsService {
  static async getOverview(orgId: string, timeRange = "30d") {
    const [leadsRes, clients, campaigns] = await Promise.all([
      LeadsRepository.findByOrg(orgId, { limit: 1000 }),
      ClientsRepository.findByOrg(orgId),
      CampaignsRepository.findByOrg(orgId),
    ]);

    const leads = leadsRes.leads;
    const totalLeads = leads.length;
    // Pipeline position today. A lead at Meeting has also passed Qualified/Interested, so each
    // funnel step counts the leads currently at that stage or beyond (Lost leads only count as discovered).
    const ORDER = ["Prospect", "Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation", "Won"];
    const reached = (stage: string) =>
      leads.filter((l) => l.stage !== "Lost" && ORDER.indexOf(l.stage) >= ORDER.indexOf(stage)).length;
    const convertedLeads = reached("Won");
    const contactedLeads = reached("Interested");
    const qualifiedLeads = reached("Qualified");
    const proposalLeads = reached("Meeting");

    const conversionRate = totalLeads > 0 ? ((convertedLeads / totalLeads) * 100).toFixed(1) : "0.0";

    const emailCampaigns = campaigns.filter((c) => !c.channel || c.channel === "Email");
    const whatsappCampaigns = campaigns.filter((c) => c.channel === "WhatsApp");
    const sumStats = (list: typeof campaigns) => ({
      sent: list.reduce((sum, c) => sum + (c.sentCount || 0), 0),
      opened: list.reduce((sum, c) => sum + (c.openedCount || 0), 0),
      replied: list.reduce((sum, c) => sum + (c.repliedCount || 0), 0),
    });
    const emailStats = sumStats(emailCampaigns);
    const whatsappStats = sumStats(whatsappCampaigns);

    return {
      kpis: {
        totalLeads,
        conversionRate: `${conversionRate}%`,
        activeClients: clients.length,
        activeCampaigns: campaigns.length,
        mrr: `₹${Math.round(clients.reduce((acc, c) => acc + (c.totalValue || 0), 0) / 12).toLocaleString("en-IN")}`,
        arr: `₹${clients.reduce((acc, c) => acc + (c.totalValue || 0), 0).toLocaleString("en-IN")}`,
      },
      funnel: [
        { stage: "Prospects", count: totalLeads, percentage: totalLeads > 0 ? 100 : 0 },
        { stage: "Qualified", count: qualifiedLeads, percentage: totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 100) : 0 },
        { stage: "Interested", count: contactedLeads, percentage: totalLeads > 0 ? Math.round((contactedLeads / totalLeads) * 100) : 0 },
        { stage: "Meeting", count: proposalLeads, percentage: totalLeads > 0 ? Math.round((proposalLeads / totalLeads) * 100) : 0 },
        { stage: "Won", count: convertedLeads, percentage: totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0 },
      ],
      channelPerformance: [
        { channel: "Email Outreach", sent: emailStats.sent, opened: emailStats.opened, replied: emailStats.replied, converted: 0, roi: "0%" },
        { channel: "WhatsApp Direct", sent: whatsappStats.sent, opened: whatsappStats.opened, replied: whatsappStats.replied, converted: 0, roi: "0%" },
        { channel: "Google Maps Discovery", sent: totalLeads, opened: qualifiedLeads, replied: contactedLeads, converted: convertedLeads, roi: "0%" },
      ],
      timeRange,
    };
  }
}
