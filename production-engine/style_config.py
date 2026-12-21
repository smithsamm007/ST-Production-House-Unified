#!/usr/bin/env python3
"""Indian Shinkai Horror Style — JARVIS / Midnight Horror Studios visual bible.

Owner directive 2026-12-21. Inspired-by grammar only: dramatic night sky,
beautiful practical light, hyper-detailed backgrounds. All art, characters,
locations and music are ORIGINAL; no copying of any film's frames, characters
or score. Story / voice / upload logic unchanged — visual style only.
All prompt builders must import from here.
"""
import json, os

STYLE_ID = "indian-shinkai-horror"
STYLE_NAME = "Indian Shinkai Horror Style"

PALETTE = {
    "midnight_blue": "#0A0A1F",
    "fog_grey": "#8A93A6",
    "diya_orange": "#FF6B00",
    "blood_red": "#8B0000",
    "moonlight_silver": "#C9D4E8",
}
NO_BRIGHT_DAYLIGHT = True

LOCATIONS = {
    "Mumbai": ["old chawl corridor at midnight", "empty local train station at midnight",
               "Marine Drive in fog", "abandoned textile mill"],
    "Delhi": ["foggy winter night street", "old haveli courtyard", "empty metro station",
              "Lodhi Garden at night"],
    "Kolkata": ["yellow tram at night in fog", "Howrah Bridge in fog",
                "old colonial house", "Victoria Memorial in rain"],
    "Varanasi": ["ghats at 3 AM in Ganga fog", "burning ghat diyas",
                 "narrow old galis at midnight"],
    "Village": ["banyan tree in fog", "old village well", "mustard fields in fog",
                "village school at night", "haunted kothi"],
    "Hill": ["Shimla misty road", "Mussoorie pine forest road", "old hill church in mist"],
}
# Owner clarification 2026-12-21: Indian locations are primary/default/preferred,
# but other countries' locations are permitted when the script needs them.
# International spots keep the same midnight fog/rain/palette/horror grammar.
DEFAULT_COUNTRY = "India"
LOCATION_POLICY = ("Indian locations primary and default; other countries' locations "
                   "allowed when script-driven, rendered in the same midnight fog/rain/"
                   "palette/horror grammar. No hard location ban.")
# No forbidden locations; kept empty for backwards-compatible imports.
FORBIDDEN_LOCATION_WORDS = []

ATMOSPHERE = ("always fog, mist, light rain or monsoon drizzle; wet roads and stone "
              "with mirror reflections in rain water; long shadows")
SKY = ("dramatic night sky: deep dark blue and purple, blood-orange moon, heavy "
       "monsoon clouds, distant lightning")
LIGHTING = ("beautiful midnight light: moonlight, streetlight glow, diya light, "
            "fog light rays, flickering tube-light")
HORROR_ELEMENTS = ["long shadows", "flickering tube-light", "old ceiling fan turning slowly",
                   "hanging wires", "crow on a wire", "broken mirror", "old TV static",
                   "empty swing moving alone"]
CHARACTERS = ("original Indian characters, simple clean design, big expressive eyes, "
              "scared emotional expression, Indian clothes: kurta, saree, school uniform or hoodie; "
              "same face and outfit in every panel (locked continuity)")
CAMERA = ("slow zoom-in, low angle, POV from behind, lens flare from streetlight, "
          "film grain, punch-in reaction close-up, dutch tilt at the twist")
GRADING = {"look": "dark cinematic teal + orange", "contrast": "high",
           "vignette_percent": 20, "saturation": "muted except diya orange and blood red",
           "ffmpeg": "eq=contrast=1.15:saturation=0.9,colorbalance=rs=-0.08:bs=0.12:rh=0.10:bh=-0.08,vignette=PI/5"}
BGM_PROMPT = ("slow Indian horror score, original: bansuri flute, soft tabla, low drone, "
              "distant temple bell, rain sound, long silences before scares; "
              "sparse, NO repetitive beat, no doom-doom")
THUMBNAIL_FORMULA = ("dramatic night sky (dark blue/purple, blood-orange moon, monsoon clouds) "
                     "+ one Indian horror location + one scared original Indian character in "
                     "foreground + glowing eyes in fog behind + bold Hindi title space, no readable gibberish text")

ART_STYLE = ("Indian Shinkai Horror: hyper-detailed original anime backgrounds of Indian "
             "locations at midnight, beautiful moonlight/streetlight/diya light, dramatic "
             "dark-blue-purple night sky with blood-orange moon and monsoon clouds, fog and "
             "wet reflections, expressive original Indian characters")
PALETTE_STR = "Midnight Blue #0A0A1F, Fog Grey, Diya Orange #FF6B00, Blood Red #8B0000, Moonlight Silver; no bright daylight"
CAMERA_STR = CAMERA
CHARACTER_STR = CHARACTERS + "; ghost as shadow/back or hair-covered figure only"

def image_prompt(scene, region="Village", spot=None, characters=None, country=None):
    """region: Indian region key (default/preferred) OR a script-driven
    international place name when country is given / region not in LOCATIONS."""
    if region in LOCATIONS:
        spot = spot or LOCATIONS[region][0]
        place = f"{spot}, {region}, {country or DEFAULT_COUNTRY}"
    else:  # script-driven international location
        place = f"{spot or region}, {country}" if country else (spot or region)
    return (f"{ART_STYLE}. Location: {place} (Indian locations preferred; "
            f"international only when script needs it). Scene: {scene}. "
            f"{SKY}. {LIGHTING}. Atmosphere: {ATMOSPHERE}. "
            f"Palette: {PALETTE_STR}. Horror details: {', '.join(HORROR_ELEMENTS[:4])}. "
            f"Characters: {characters or CHARACTERS}. Camera: {CAMERA}. "
            f"Grading: {GRADING['look']}, high contrast, vignette 20%. "
            f"Original art, no text, no watermark, no logo.")

def video_prompt(scene, region="Village", spot=None, characters=None, country=None):
    return (image_prompt(scene, region, spot, characters, country) +
            " Motion: slow zoom-in, fog drifting, rain streaks, flickering practical light, "
            "character breathing and blinking, lip-sync on speaking close-ups, changing camera direction per beat.")

def thumbnail_prompt(title, region="Varanasi", spot=None, country=None):
    if region in LOCATIONS:
        spot = spot or LOCATIONS[region][0]
        place = f"{spot}, {region}, {country or DEFAULT_COUNTRY}"
    else:
        place = f"{spot or region}, {country}" if country else (spot or region)
    return (f"Thumbnail: {THUMBNAIL_FORMULA}. Location: {place}. "
            f"Title space for: {title}. Palette: {PALETTE_STR}. {SKY}. {ATMOSPHERE}.")

SAMPLE_PROMPTS = {
    "Mumbai chawl": lambda: image_prompt(
        "a young woman in a kurta freezes in a rain-wet chawl corridor, one tube-light flickering, a shadow standing at the far end",
        "Mumbai", "old chawl corridor at midnight"),
    "Varanasi ghat": lambda: image_prompt(
        "a boatman in a hoodie stares at a lone figure standing in Ganga fog beside floating diyas at 3 AM",
        "Varanasi", "ghats at 3 AM in Ganga fog"),
    "Village kothi": lambda: image_prompt(
        "a school-uniform girl with a lantern before a haunted kothi, empty swing moving alone under a banyan tree",
        "Village", "haunted kothi"),
}

def style_summary():
    return {"style_id": STYLE_ID, "style_name": STYLE_NAME, "palette": PALETTE,
            "regions": list(LOCATIONS), "location_policy": LOCATION_POLICY, "grading": GRADING, "bgm_prompt": BGM_PROMPT,
            "thumbnail_formula": THUMBNAIL_FORMULA, "camera": CAMERA,
            "originality": "inspired-by grammar only; original art/characters/music, no copied frames"}

def export_json(path=None):
    path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "style_config.json")
    data = {**style_summary(), "locations": LOCATIONS, "atmosphere": ATMOSPHERE, "sky": SKY,
            "lighting": LIGHTING, "horror_elements": HORROR_ELEMENTS, "characters": CHARACTERS,
            "art_style": ART_STYLE, "palette_str": PALETTE_STR,
            "sample_prompts": {k: fn() for k, fn in SAMPLE_PROMPTS.items()}}
    with open(path, "w") as f:
        json.dump(data, f, indent=1)
    return path

if __name__ == "__main__":
    print(json.dumps(style_summary(), indent=1))
    for k, fn in SAMPLE_PROMPTS.items():
        print(f"\n[{k}] {fn()}")
