import { AppModule } from "../../common/module.interface.js";
import { discoveryRouter } from "./discovery.routes.js";

export const discoveryModule: AppModule = {
  name: "discovery",
  routePrefix: "/discovery",
  router: discoveryRouter,
};

export { DiscoveryService } from "./discovery.service.js";
