"""Cross-check the browser calculations against the Python packages."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

import closedloop as cl
import hydroloop as hl
import rasbudget as rb

WEB = Path(__file__).resolve().parent.parent / "web"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def js(fn, **kwargs):
    script = "const d=require(process.argv[1]);console.log(JSON.stringify(d[process.argv[2]](JSON.parse(process.argv[3]))))"
    out = subprocess.run(["node", "-e", script, str(WEB / "designer.js"), fn, json.dumps(kwargs)], capture_output=True, text=True)
    if out.returncode != 0:
        raise RuntimeError(out.stderr)
    return json.loads(out.stdout)


@pytest.mark.parametrize("comp", [dict(), dict(biomass_h=1.8, biomass_o=0.5, biomass_n=0.2, nitrogen_source="nitrate"),
                                  dict(biomass_h=1.6, biomass_o=0.6, biomass_n=0.05, nitrogen_source="ammonium")])
def test_crew_matches_closedloop(comp):
    kw = dict(crew=4, o2_demand_kg=0.818, co2_output_kg=1.04, biomass_g_m2=23.0, harvest_index=0.4, food_demand_kg=0.6, **comp)
    got, want = js("crew", **kw), cl.size_crop_area(**kw)
    for key in ("o2_per_m2_g", "co2_per_m2_g", "area_for_o2_m2", "area_for_co2_m2", "area_for_food_m2"):
        assert got[key] == pytest.approx(getattr(want, key), rel=1e-12), key


def test_crew_warns_about_gas_mismatch_and_shortfall():
    got = js("crew", crew=4, o2_demand_kg=0.818, co2_output_kg=1.04, biomass_g_m2=23.0, area_m2=50.0)
    assert len(got["warnings"]) == 2
    assert got["o2_closure"] == pytest.approx(50.0 / got["area_for_o2_m2"])


RAS = dict(feed_kg_day=60, protein_fraction=0.40, n_waste_fraction=0.50, tank_tan_mg_l=1.5, removal_efficiency=0.50,
           vtr_g_m3_day=350, passive_nitrification_fraction=0.20, effluent_l_day=5000)


def test_ras_matches_rasbudget():
    got, want = js("ras", **RAS), rb.ras_budget(**RAS)
    pairs = {"tan_production_kg_day": want.tan_production_kg_day, "effluent_tan_loss_kg_day": want.effluent_tan_loss_kg_day,
             "biofilter_load_kg_day": want.biofilter_load_kg_day, "biofilter_flow_l_day": want.biofilter_flow_l_day,
             "biofilter_flow_m3_hour": want.biofilter_flow_m3_hour, "media_volume_m3": want.media_volume_m3,
             "tan_nitrified_kg_day": want.tan_nitrified_kg_day, "nitrification_o2_kg_day": want.oxygen_demand_kg_day,
             "alkalinity_kg_caco3_day": want.alkalinity_demand_kg_caco3_day, "nitrate_n_mg_l": want.nitrate_n_mg_l}
    for key, value in pairs.items():
        assert got[key] == pytest.approx(value, rel=1e-12), key
    demand = rb.oxygen_demand(60)
    assert got["o2_demand_kg_day"] == pytest.approx(demand.total)
    assert got["o2_fish_kg_day"] == pytest.approx(demand.fish)
    assert got["co2_production_kg_day"] == pytest.approx(rb.co2_production(demand.total))
    assert got["tss_production_kg_day"] == pytest.approx(rb.tss_production(60))


def test_ras_reproduces_published_flow_and_warns():
    got = js("ras", **{**RAS, "effluent_l_day": 0})
    assert got["biofilter_flow_l_day"] == pytest.approx(2_453_333, rel=5e-3)
    assert got["nitrate_n_mg_l"] is None and len(got["warnings"]) == 1
    over = js("ras", **RAS, nitrate_limit_mg_l=100)
    assert any("exceeds the limit" in w for w in over["warnings"])


def test_aquaponics_matches_rasbudget():
    kw = dict(feed_kg_day=2.0, protein_fraction=0.40, n_waste_fraction=0.50, plant_biomass_g_m2_day=8.0, plant_n_fraction=0.04,
              available_fraction=0.8, plant_area_m2=100.0)
    got, want = js("aquaponics", **kw), rb.aquaponics_balance(**kw)
    for key in ("nitrogen_released_g_day", "nitrogen_available_g_day", "plant_uptake_g_m2_day", "area_for_balance_m2",
                "feed_per_area_g_m2_day", "uptake_fraction", "nitrogen_surplus_g_day"):
        assert got[key] == pytest.approx(getattr(want, key), rel=1e-12), key
    assert len(got["warnings"]) == 1
    big = js("aquaponics", **{**kw, "plant_area_m2": 400.0})
    assert any("supplementary nitrogen" in w for w in big["warnings"])


def test_hydroponic_matches_hydroloop():
    kw = dict(ppfd_umol_m2_s=500, photoperiod_h=16, lamp_efficacy_umol_per_j=2.5, rue_g_per_mol=0.59, absorbed_fraction=0.9, delivery_efficiency=0.85)
    got, want = js("hydroponic", **kw, growing_area_m2=20), hl.light_budget(**kw)
    for key in ("dli_mol_m2_day", "energy_kwh_m2_day", "biomass_g_m2_day", "biomass_g_per_kwh"):
        assert got[key] == pytest.approx(getattr(want, key), rel=1e-12), key
    assert got["energy_kwh_day"] == pytest.approx(want.energy_kwh_m2_day * 20)
    w = hl.water_balance(makeup_l=500.0, fresh_harvest_kg=20.0, harvest_water_fraction=0.95, discharged_l=50.0)
    got = js("hydroponic", **kw, makeup_l=500.0, fresh_harvest_kg=20.0, harvest_water_fraction=0.95, discharged_l=50.0)
    assert got["unaccounted_water_l"] == pytest.approx(w.unaccounted_l)
    assert got["water_per_kg_fresh"] == pytest.approx(w.water_per_kg_fresh)


@pytest.mark.parametrize("fn, kwargs", [("crew", dict(crew=0, o2_demand_kg=1, co2_output_kg=1, biomass_g_m2=10)),
                                        ("ras", dict(feed_kg_day=60)), ("aquaponics", dict(feed_kg_day=1, protein_fraction=1.5)),
                                        ("hydroponic", dict(ppfd_umol_m2_s=500, photoperiod_h=30, lamp_efficacy_umol_per_j=2, rue_g_per_mol=0.5))])
def test_invalid_input_is_rejected(fn, kwargs):
    with pytest.raises(RuntimeError):
        js(fn, **kwargs)


def test_every_system_has_a_method_statement():
    script = "const D=require(process.argv[1]);console.log(JSON.stringify(D.methods))"
    out = subprocess.run(["node", "-e", script, str(WEB / "designer.js")], capture_output=True, text=True, check=True)
    methods = json.loads(out.stdout)
    assert set(methods) == {"crew", "ras", "aquaponics", "hydroponic"}
    assert all(len(v) >= 3 and all(isinstance(m, str) and m.endswith(".") for m in v) for v in methods.values())
