"""
Studio Asset Pipeline v4 — Procedural 3D Skeletal Animation Library

Drives the 20-bone Settlers-IV Armature with smooth cyclic Richard Williams
gaits, loaded carry walks, profession-specific 8-frame work/combat cycles
(chop, hammer, slash), calm breathing idles, planted-boot crouches, and a
smooth 6-frame 3D collapse death animation.
"""

from __future__ import annotations

import math
from typing import Any, Dict

import bpy
from mathutils import Euler


def _reset_pose(arm: bpy.types.Object) -> None:
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _rot(pb: bpy.types.PoseBone, rx_deg: float, ry_deg: float = 0.0, rz_deg: float = 0.0) -> None:
    pb.rotation_euler = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), "XYZ")


def apply_settler_pose(
    arm: bpy.types.Object,
    anim_name: str,
    frame_idx: int,
    frame_count: int,
    props: Dict[str, Any],
) -> None:
    """Apply exact pose at normalized phase `frame_idx / frame_count` with foot grounding."""
    _reset_pose(arm)
    pb = arm.pose.bones
    t = (frame_idx % max(1, frame_count)) / float(max(1, frame_count))
    phi = t * math.pi * 2.0
    stride_s = float(props.get("strideScale", 1.0))
    bob_s = float(props.get("bobScale", 1.0))
    swing_s = float(props.get("swingScale", 1.0))

    if anim_name in ("walk", "carry"):
        is_carry = anim_name == "carry"
        # Richard Williams symmetric gait: R(phi) = L(phi + pi)
        hip_amp = 31.0 * stride_s
        l_hip = math.sin(phi) * hip_amp
        r_hip = math.sin(phi + math.pi) * hip_amp
        # Knee bends most on swing (when thigh swings forward past neutral)
        l_knee = max(0.0, math.sin(phi - 0.9)) * 42.0 * stride_s
        r_knee = max(0.0, math.sin(phi + math.pi - 0.9)) * 42.0 * stride_s
        l_foot = -l_hip * 0.45 - l_knee * 0.25
        r_foot = -r_hip * 0.45 - r_knee * 0.25

        # Double-frequency pelvis bob (lowest on contact, highest on passing)
        bob = (1.0 - math.cos(phi * 2.0)) * 0.018 * bob_s - 0.016
        pelvis_sway = math.sin(phi) * 0.012
        twist = math.sin(phi) * 9.0

        pb["pelvis"].location = (pelvis_sway, 0.0, bob)
        _rot(pb["pelvis"], 4.0 if not is_carry else 7.0, twist, math.sin(phi) * 4.0)
        _rot(pb["spine"], 5.0 if is_carry else 3.0, -twist * 1.1)
        _rot(pb["chest"], 4.0, -twist * 0.6)
        _rot(pb["head"], -6.0 if is_carry else -4.0, twist * 0.5)

        _rot(pb["thigh_L"], l_hip)
        _rot(pb["shin_L"], -l_knee)
        _rot(pb["foot_L"], l_foot)

        _rot(pb["thigh_R"], r_hip)
        _rot(pb["shin_R"], -r_knee)
        _rot(pb["foot_R"], r_foot)

        if is_carry:
            # Both arms raised forward cradling crate at chest socket
            for side, sgn in (("L", -1.0), ("R", 1.0)):
                _rot(pb[f"upper_arm_{side}"], 56.0, 0.0, sgn * -12.0)
                _rot(pb[f"forearm_{side}"], 52.0, 0.0, sgn * -16.0)
                _rot(pb[f"hand_{side}"], -12.0)
        else:
            arm_amp = 28.0 * swing_s
            _rot(pb["upper_arm_L"], math.sin(phi + math.pi) * arm_amp)
            _rot(pb["forearm_L"], max(6.0, 14.0 + math.sin(phi + math.pi) * 16.0))
            _rot(pb["upper_arm_R"], math.sin(phi) * arm_amp)
            _rot(pb["forearm_R"], max(6.0, 14.0 + math.sin(phi) * 16.0))

    elif anim_name == "carry_idle":
        br = math.sin(phi)
        pb["pelvis"].location = (0.0, 0.0, br * 0.008)
        _rot(pb["spine"], 3.0 + br * 1.5)
        _rot(pb["head"], -3.0, br * 4.0)
        for side, sgn in (("L", -1.0), ("R", 1.0)):
            _rot(pb[f"upper_arm_{side}"], 58.0, 0.0, sgn * -12.0)
            _rot(pb[f"forearm_{side}"], 52.0, 0.0, sgn * -16.0)

    elif anim_name == "idle":
        br = math.sin(phi)
        look = math.sin(phi) * 7.0
        pb["pelvis"].location = (0.0, 0.0, br * 0.007)
        _rot(pb["spine"], br * 2.0)
        _rot(pb["chest"], br * 2.0, look * 0.35)
        _rot(pb["head"], -br * 1.5, look)
        _rot(pb["upper_arm_L"], 4.0 + br * 3.0, 0.0, -4.0)
        _rot(pb["forearm_L"], 12.0)
        _rot(pb["upper_arm_R"], 4.0 - br * 2.5, 0.0, 4.0)
        _rot(pb["forearm_R"], 14.0)

    elif anim_name == "crouch":
        # Progressive bend down & back up over 4 frames (planted feet!)
        bend = math.sin(t * math.pi)
        pb["pelvis"].location = (0.0, 0.0, -0.115 * bend)
        _rot(pb["pelvis"], 22.0 * bend)
        _rot(pb["spine"], 24.0 * bend)
        _rot(pb["head"], -30.0 * bend)
        for side in ("L", "R"):
            _rot(pb[f"thigh_{side}"], 52.0 * bend)
            _rot(pb[f"shin_{side}"], -78.0 * bend)
            _rot(pb[f"foot_{side}"], 26.0 * bend)
            _rot(pb[f"upper_arm_{side}"], 48.0 * bend)
            _rot(pb[f"forearm_{side}"], 28.0 * bend)

    elif anim_name == "chop":
        # 8-frame woodcutter axe chop: wind-up high -> snappy strike down -> follow-through -> recover
        # Peak strike near t=0.55
        strike = math.sin(phi - 0.8)
        coil = max(0.0, math.sin(phi + 0.8))
        pb["pelvis"].location = (0.0, 0.0, -0.025 * max(0.0, strike))
        _rot(pb["pelvis"], 8.0 * max(0.0, strike), -14.0 * coil + 12.0 * strike)
        _rot(pb["spine"], -16.0 * coil + 24.0 * max(0.0, strike), -16.0 * coil + 14.0 * strike)
        _rot(pb["head"], 10.0 * coil - 12.0 * max(0.0, strike))
        _rot(pb["thigh_L"], 14.0)
        _rot(pb["shin_L"], -14.0)
        _rot(pb["thigh_R"], -14.0)
        _rot(pb["shin_R"], -8.0)
        # Right hand swings axe overhead -> down hard
        _rot(pb["upper_arm_R"], 115.0 * coil + 35.0 * (1.0 - coil) - 55.0 * max(0.0, strike), 0.0, 12.0)
        _rot(pb["forearm_R"], 42.0 * coil + 18.0)
        _rot(pb["upper_arm_L"], 92.0 * coil + 28.0 - 40.0 * max(0.0, strike), 0.0, -24.0)
        _rot(pb["forearm_L"], 45.0)

    elif anim_name == "hammer":
        # 8-frame crisp builder mallet hammering loop
        hit = math.sin(phi * 1.0 - 0.4)
        raise_a = max(0.0, -hit)
        drop_a = max(0.0, hit)
        pb["pelvis"].location = (0.0, 0.0, -0.02 * drop_a)
        _rot(pb["spine"], -8.0 * raise_a + 18.0 * drop_a, 8.0 * drop_a)
        _rot(pb["head"], -10.0 * drop_a)
        _rot(pb["thigh_L"], 10.0)
        _rot(pb["thigh_R"], -10.0)
        _rot(pb["upper_arm_R"], 92.0 * raise_a + 18.0 * drop_a, 0.0, 8.0)
        _rot(pb["forearm_R"], 58.0 * raise_a + 16.0 * drop_a)
        _rot(pb["upper_arm_L"], 24.0, 0.0, -10.0)
        _rot(pb["forearm_L"], 36.0)

    elif anim_name == "slash":
        # 8-frame Roman legionary shield brace + Gladius slash
        arc = math.sin(phi - 0.5)
        wind = max(0.0, -arc)
        hit = max(0.0, arc)
        pb["pelvis"].location = (0.0, 0.0, -0.02 * hit)
        _rot(pb["pelvis"], 6.0, -18.0 * wind + 22.0 * hit)
        _rot(pb["spine"], 10.0 * hit, -20.0 * wind + 24.0 * hit)
        _rot(pb["head"], -6.0, -10.0 * hit)
        _rot(pb["thigh_L"], 18.0)
        _rot(pb["shin_L"], -18.0)
        _rot(pb["thigh_R"], -16.0)
        # Left arm braces Scutum forward
        _rot(pb["upper_arm_L"], 46.0, 0.0, -12.0)
        _rot(pb["forearm_L"], 38.0, 0.0, -18.0)
        # Right arm slashes Gladius across
        _rot(pb["upper_arm_R"], 98.0 * wind + 24.0 * hit, 0.0, 26.0 * wind - 24.0 * hit)
        _rot(pb["forearm_R"], 42.0 * wind + 14.0)

    elif anim_name == "bow_draw":
        # 8-frame Roman auxiliary archer: aim steady -> draw arrow back to cheek -> release recoil
        draw = max(0.0, math.sin(phi - 0.35))
        pb["pelvis"].location = (0.0, 0.0, -0.012 * draw)
        _rot(pb["pelvis"], 4.0, -28.0)
        _rot(pb["spine"], 2.0, -14.0)
        _rot(pb["head"], -2.0, 28.0)
        _rot(pb["thigh_L"], 18.0)
        _rot(pb["shin_L"], -16.0)
        _rot(pb["thigh_R"], -16.0)
        # Left arm braces bow straight ahead
        _rot(pb["upper_arm_L"], 84.0, 0.0, -10.0)
        _rot(pb["forearm_L"], 12.0, 0.0, -6.0)
        # Right arm pulls bowstring smoothly back toward cheek
        _rot(pb["upper_arm_R"], 78.0 - 26.0 * draw, 0.0, 22.0 * draw)
        _rot(pb["forearm_R"], 28.0 + 62.0 * draw, 0.0, -12.0)

    elif anim_name == "scythe":
        # 8-frame smooth wide harvesting scythe sweep across the front
        sw = math.sin(phi)
        wind = max(0.0, -sw)
        sweep = max(0.0, sw)
        pb["pelvis"].location = (0.0, 0.0, -0.028 * abs(sw))
        _rot(pb["pelvis"], 10.0, -22.0 * wind + 26.0 * sweep)
        _rot(pb["spine"], 14.0, -26.0 * wind + 28.0 * sweep)
        _rot(pb["head"], -14.0, 12.0 * wind - 12.0 * sweep)
        _rot(pb["thigh_L"], 16.0)
        _rot(pb["shin_L"], -18.0)
        _rot(pb["thigh_R"], -14.0)
        _rot(pb["upper_arm_R"], 34.0, 0.0, 24.0 * wind - 24.0 * sweep)
        _rot(pb["forearm_R"], 20.0 + 12.0 * sweep)
        _rot(pb["upper_arm_L"], 40.0, 0.0, -18.0 + 18.0 * sweep)
        _rot(pb["forearm_L"], 26.0)

    elif anim_name == "prospect":
        # 8-frame geologist crouched rock-inspection double-tap
        tap = max(0.0, math.sin(phi * 2.0))
        pb["pelvis"].location = (0.0, 0.0, -0.048)
        _rot(pb["pelvis"], 16.0)
        _rot(pb["spine"], 18.0, 6.0 * tap)
        _rot(pb["head"], -24.0)
        for side in ("L", "R"):
            _rot(pb[f"thigh_{side}"], 26.0)
            _rot(pb[f"shin_{side}"], -34.0)
            _rot(pb[f"foot_{side}"], 8.0)
        _rot(pb["upper_arm_R"], 82.0 * (1.0 - tap) + 32.0 * tap, 0.0, 10.0)
        _rot(pb["forearm_R"], 44.0 * (1.0 - tap) + 18.0 * tap)
        _rot(pb["upper_arm_L"], 34.0, 0.0, -12.0)
        _rot(pb["forearm_L"], 36.0)

    elif anim_name == "mine_pick":
        # 8-frame overhead pickaxe swing down into ore vein
        strike = math.sin(phi - 0.7)
        coil = max(0.0, -strike)
        hit = max(0.0, strike)
        pb["pelvis"].location = (0.0, 0.0, -0.03 * hit)
        _rot(pb["pelvis"], 10.0 * hit, -12.0 * coil + 12.0 * hit)
        _rot(pb["spine"], -18.0 * coil + 28.0 * hit, -14.0 * coil + 14.0 * hit)
        _rot(pb["head"], 10.0 * coil - 14.0 * hit)
        _rot(pb["thigh_L"], 16.0)
        _rot(pb["shin_L"], -16.0)
        _rot(pb["thigh_R"], -14.0)
        _rot(pb["shin_R"], -10.0)
        _rot(pb["upper_arm_R"], 124.0 * coil + 22.0 * hit, 0.0, 10.0)
        _rot(pb["forearm_R"], 44.0 * coil + 16.0 * hit)
        _rot(pb["upper_arm_L"], 98.0 * coil + 24.0 * hit, 0.0, -22.0)
        _rot(pb["forearm_L"], 44.0)

    elif anim_name == "death":
        # 6-frame stagger -> kneel -> collapse flat onto ground Z=0
        p = frame_idx / float(max(1, frame_count - 1))
        fall = p * p
        pb["root"].location = (0.0, 0.0, -0.02 * fall)
        _rot(pb["root"], -86.0 * fall, 10.0 * fall, 0.0)
        _rot(pb["spine"], 18.0 * (1.0 - fall))
        _rot(pb["head"], -22.0 * p)
        _rot(pb["thigh_L"], 34.0 * p)
        _rot(pb["shin_L"], -48.0 * p)
        _rot(pb["thigh_R"], 18.0 * p)
        _rot(pb["upper_arm_L"], 25.0 + 40.0 * fall, 0.0, -32.0 * p)
        _rot(pb["upper_arm_R"], 20.0 + 35.0 * fall, 0.0, 38.0 * p)

    bpy.context.view_layer.update()
