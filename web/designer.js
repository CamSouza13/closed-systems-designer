/* designer.js: steady-state mass balances for closed biological systems.
 * JavaScript ports of functions in the closedloop, rasbudget, and hydroloop
 * Python packages. tests/test_designer.py checks each against its source.
 */
(function (root) {
  "use strict";
  var M_C = 12.011, M_H = 1.008, M_O = 15.999, M_N = 14.007;
  var M_O2 = 2 * M_O, M_CO2 = M_C + 2 * M_O, M_CACO3 = 40.078 + M_C + 3 * M_O;
  var N_PER_PROTEIN = 0.16, TAN_PER_N = 1.2;

  function num(o, k, opt) {
    var v = o[k];
    if (v === undefined || v === null || v === "") { if (opt) return null; throw new Error(k + " is required"); }
    if (typeof v !== "number" || !isFinite(v)) throw new Error(k + " must be a number");
    if (v < 0) throw new Error(k + " must be non-negative");
    return v;
  }
  function frac(o, k, opt) { var v = num(o, k, opt); if (v !== null && v > 1) throw new Error(k + " must be between 0 and 1"); return v; }
  function pos(o, k) { var v = num(o, k); if (v <= 0) throw new Error(k + " must be positive"); return v; }
  function dflt(v, d) { return v === null ? d : v; }

  function stoichiometry(h, o, n, source) {
    var o2;
    if (source === "nitrate") o2 = 1 + h / 4 + 5 * n / 4 - o / 2;
    else if (source === "ammonium" || source === undefined || source === null || source === "") o2 = 1 + (h - 3 * n) / 4 - o / 2;
    else throw new Error("nitrogen_source must be ammonium or nitrate");
    if (!(o2 > 0)) throw new Error("this composition releases no oxygen on synthesis");
    var mm = M_C + h * M_H + o * M_O + n * M_N;
    return { o2_per_gram: o2 * M_O2 / mm, co2_per_gram: M_CO2 / mm, assimilation_quotient: 1 / o2 };
  }

  /* Crew life support: crop area that balances gas and food demand. */
  function crew(i) {
    var n = pos(i, "crew"), o2 = pos(i, "o2_demand_kg"), co2 = pos(i, "co2_output_kg"), b = pos(i, "biomass_g_m2");
    var hi = frac(i, "harvest_index", true), food = num(i, "food_demand_kg", true), area = num(i, "area_m2", true);
    var st = stoichiometry(dflt(num(i, "biomass_h", true), 2), dflt(num(i, "biomass_o", true), 1), dflt(num(i, "biomass_n", true), 0), i.nitrogen_source);
    var out = { o2_per_m2_g: b * st.o2_per_gram, co2_per_m2_g: b * st.co2_per_gram, crew_o2_demand_kg: n * o2, crew_co2_output_kg: n * co2 };
    out.area_for_o2_m2 = n * o2 * 1000 / out.o2_per_m2_g;
    out.area_for_co2_m2 = n * co2 * 1000 / out.co2_per_m2_g;
    out.area_for_food_m2 = (food !== null && hi) ? n * food * 1000 / (b * hi) : null;
    var w = [];
    var gap = Math.abs(out.area_for_o2_m2 - out.area_for_co2_m2) / Math.max(out.area_for_o2_m2, out.area_for_co2_m2);
    if (gap > 0.05) w.push("The areas needed for oxygen and for carbon dioxide differ by " + (100 * gap).toFixed(0) + " percent. One gas will be in surplus.");
    if (area !== null) {
      out.o2_closure = Math.min(1, area * out.o2_per_m2_g / 1000 / out.crew_o2_demand_kg);
      out.co2_removal_fraction = Math.min(1, area * out.co2_per_m2_g / 1000 / out.crew_co2_output_kg);
      if (out.area_for_food_m2 !== null) out.food_closure = Math.min(1, area / out.area_for_food_m2);
      if (out.o2_closure < 1) w.push("The available area supplies " + (100 * out.o2_closure).toFixed(0) + " percent of oxygen demand.");
    }
    out.warnings = w;
    return out;
  }

  /* Recirculating aquaculture: nitrogen, oxygen, carbon dioxide, and solids. */
  function ras(i) {
    var feed = num(i, "feed_kg_day"), protein = frac(i, "protein_fraction"), waste = frac(i, "n_waste_fraction");
    var tank = pos(i, "tank_tan_mg_l"), eff = frac(i, "removal_efficiency"), vtr = pos(i, "vtr_g_m3_day");
    if (eff === 0) throw new Error("removal_efficiency must be greater than 0");
    var passiveF = dflt(frac(i, "passive_nitrification_fraction", true), 0), effluent = dflt(num(i, "effluent_l_day", true), 0);
    var production = feed * protein * waste * N_PER_PROTEIN * TAN_PER_N;
    var loss = effluent * tank / 1e6, passive = production * passiveF;
    var load = Math.max(production * (1 - passiveF) - loss, 0);
    var flow = load * 1e6 / (eff * tank), nitrified = load + passive;
    var o2Fish = feed * dflt(num(i, "o2_per_feed_fish", true), 0.25);
    var o2Nit = feed * dflt(num(i, "o2_per_feed_nitrifiers", true), 0.12);
    var o2Het = feed * dflt(num(i, "o2_per_feed_heterotrophs", true), 0.13);
    var o2 = o2Fish + o2Nit + o2Het;
    var out = {
      tan_production_kg_day: production, effluent_tan_loss_kg_day: loss, biofilter_load_kg_day: load,
      biofilter_flow_l_day: flow, biofilter_flow_m3_hour: flow / 1000 / 24, media_volume_m3: load * 1000 / vtr,
      tan_nitrified_kg_day: nitrified,
      nitrification_o2_kg_day: nitrified / TAN_PER_N * 2 * M_O2 / M_N,
      alkalinity_kg_caco3_day: nitrified / TAN_PER_N * M_CACO3 / M_N,
      o2_demand_kg_day: o2, o2_fish_kg_day: o2Fish, co2_production_kg_day: o2 * dflt(num(i, "co2_per_o2", true), 1.375),
      tss_production_kg_day: feed * dflt(num(i, "tss_per_feed", true), 0.25),
      nitrate_n_mg_l: effluent > 0 ? nitrified / TAN_PER_N * 1e6 / effluent : null
    };
    var w = [];
    if (effluent === 0) w.push("No water exchange is entered, so nitrate accumulates without limit unless it is removed another way.");
    if (out.nitrate_n_mg_l !== null && i.nitrate_limit_mg_l && out.nitrate_n_mg_l > i.nitrate_limit_mg_l)
      w.push("Steady-state nitrate-nitrogen of " + out.nitrate_n_mg_l.toFixed(0) + " mg/L exceeds the limit of " + i.nitrate_limit_mg_l + " mg/L.");
    out.warnings = w;
    return out;
  }

  /* Aquaponics: plant area that balances fish nitrogen release. */
  function aquaponics(i) {
    var feed = num(i, "feed_kg_day"), protein = frac(i, "protein_fraction"), waste = frac(i, "n_waste_fraction");
    var b = pos(i, "plant_biomass_g_m2_day"), pn = frac(i, "plant_n_fraction");
    if (pn === 0) throw new Error("plant_n_fraction must be greater than 0");
    var avail = dflt(frac(i, "available_fraction", true), 1), area = num(i, "plant_area_m2", true);
    var released = feed * 1000 * protein * N_PER_PROTEIN * waste, available = released * avail, uptake = b * pn;
    var need = available / uptake;
    var out = { nitrogen_released_g_day: released, nitrogen_available_g_day: available, plant_uptake_g_m2_day: uptake,
                area_for_balance_m2: need, feed_per_area_g_m2_day: need ? feed * 1000 / need : null };
    var w = [];
    if (area !== null) {
      var taken = Math.min(available, area * uptake);
      out.uptake_fraction = available ? taken / available : 0;
      out.nitrogen_surplus_g_day = available - taken;
      if (out.uptake_fraction < 1) w.push("Plants take up " + (100 * out.uptake_fraction).toFixed(0) + " percent of the available nitrogen. The rest accumulates as nitrate or must be removed.");
      else if (area > need * 1.05) w.push("The plant area exceeds what the fish can supply. Plants will need supplementary nitrogen.");
    }
    out.warnings = w;
    return out;
  }

  /* Hydroponics: light, energy, expected biomass, and water. */
  function hydroponic(i) {
    var ppfd = num(i, "ppfd_umol_m2_s"), hours = num(i, "photoperiod_h"), efficacy = pos(i, "lamp_efficacy_umol_per_j"), rue = num(i, "rue_g_per_mol");
    if (hours > 24) throw new Error("photoperiod_h must be at most 24");
    var absorbed = dflt(frac(i, "absorbed_fraction", true), 1), delivery = dflt(frac(i, "delivery_efficiency", true), 1);
    if (absorbed === 0 || delivery === 0) throw new Error("fractions must be greater than 0");
    var area = num(i, "growing_area_m2", true);
    var dli = ppfd * hours * 3600 / 1e6, kwh = dli * 1e6 / (efficacy * delivery) / 3.6e6, biomass = dli * absorbed * rue;
    var out = { dli_mol_m2_day: dli, energy_kwh_m2_day: kwh, biomass_g_m2_day: biomass, biomass_g_per_kwh: kwh ? biomass / kwh : 0 };
    if (area !== null) { out.energy_kwh_day = kwh * area; out.biomass_kg_day = biomass * area / 1000; }
    var makeup = num(i, "makeup_l", true), fresh = num(i, "fresh_harvest_kg", true), wf = frac(i, "harvest_water_fraction", true);
    var w = [];
    if (makeup !== null && fresh !== null && wf !== null) {
      var discharged = dflt(num(i, "discharged_l", true), 0);
      out.harvest_water_l = fresh * wf;
      out.unaccounted_water_l = makeup - out.harvest_water_l - discharged;
      out.water_per_kg_fresh = fresh ? makeup / fresh : null;
      if (out.unaccounted_water_l < 0) w.push("Harvest water and discharge exceed the make-up water. Check the entries or the change in stored water.");
    }
    out.warnings = w;
    return out;
  }

  /* Method statements printed in the design report, one list per system. */
  var methods = {
    crew: ["Gas exchange per gram of dry biomass follows from the stoichiometry of forming biomass of composition CHxOyNz from carbon dioxide, water, and the chosen nitrogen source.",
      "Required area is crew demand divided by exchange per square metre. Oxygen, carbon dioxide, and food are sized separately.",
      "Closure is the supplied fraction of demand at the available area, capped at 1."],
    ras: ["TAN production = feed x protein fraction x nitrogen not retained x 0.16 g N per g protein x 1.2 g TAN per g N (Losordo and DeLong 2015).",
      "Biofilter flow = TAN load / (removal efficiency x tank TAN limit). Media volume = TAN load / volumetric conversion rate.",
      "Nitrification oxygen and alkalinity follow from NH4+ + 2 O2 -> NO3- + 2 H+ + H2O, with 1 mol CaCO3 neutralizing 2 mol H+.",
      "Oxygen demand, carbon dioxide production, and solids production use per-feed coefficients. The defaults are the design values of Ebeling and Timmons (2012).",
      "Steady-state nitrate-nitrogen = nitrogen nitrified / water exchange."],
    aquaponics: ["Nitrogen released = feed x protein fraction x 0.16 g N per g protein x fraction not retained by fish.",
      "Plant uptake per square metre = dry biomass productivity x nitrogen fraction of dry biomass.",
      "Balancing area = nitrogen available to plants / uptake per square metre."],
    hydroponic: ["Daily light integral = PPFD x photoperiod x 3600 / 1e6.",
      "Lighting energy = light delivered / (lamp efficacy x delivery efficiency).",
      "Dry biomass = daily light integral x absorbed fraction x radiation use efficiency. The relation is linear in light.",
      "Water lost as vapor or leaks = make-up water minus water in the harvest minus discharge."]
  };
  var api = { crew: crew, ras: ras, aquaponics: aquaponics, hydroponic: hydroponic, stoichiometry: stoichiometry, methods: methods, version: "0.1.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Designer = api;
})(typeof self !== "undefined" ? self : this);
