#!/usr/bin/env python3
"""Cross-sections proving the DJI Mic Mini fits, with the TX outline overlaid."""
import numpy as np, trimesh
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

m = trimesh.load("buaya_case/BUAYA_DJI_MicMini_Case.stl")

# TX placement inside the case (matches croc_case.py v2): pocket centred on y=0,
# TX rests on the floor at z=WALL_BOTTOM. TX = W(X) x D(Y) x H(Z) = 26.06 x 15.96 x 26.55.
TXW, TXD, TXH, WB = 26.06, 15.96, 26.55, 2.6
tx_y0, tx_z0 = -TXD/2, WB                 # rests on the floor

def sect_world(normal, cols):
    """Section the mesh and return entity polylines in TRUE world coords (cols)."""
    s = m.section(plane_origin=[0, 0, 12], plane_normal=normal)
    segs = []
    if s is None:
        return segs
    for e in s.entities:
        v = s.vertices[e.points]
        segs.append(v[:, cols])
    return segs

fig, axes = plt.subplots(1, 2, figsize=(11, 6))

# --- YZ section (cut through X=0): depth (front/back) × height -> mouth, USB, walls
ax = axes[0]
for pts in sect_world([1, 0, 0], [1, 2]):       # world (Y, Z)
    ax.plot(pts[:, 0], pts[:, 1], color="#1f7a3f", lw=1.6)
ax.add_patch(Rectangle((tx_y0, tx_z0), TXD, TXH, fill=True, color="#ffd23f",
                       alpha=0.5, ec="#c79100", lw=1.5, label="DJI Mic Mini TX"))
ax.set_title("Section X=0  (depth × height)\nfront = right(+Y), mouth open at top, USB slot bottom")
ax.set_xlabel("Y  front(+) / back(−)  [mm]"); ax.set_ylabel("Z  height [mm]")
ax.legend(loc="upper right", fontsize=8); ax.set_aspect("equal"); ax.grid(alpha=.2)

# --- XZ section (cut through Y=0): width × height -> side button windows
ax = axes[1]
for pts in sect_world([0, 1, 0], [0, 2]):       # world (X, Z)
    ax.plot(pts[:, 0], pts[:, 1], color="#1f7a3f", lw=1.6)
ax.add_patch(Rectangle((-TXW/2, tx_z0), TXW, TXH, fill=True, color="#ffd23f",
                       alpha=0.5, ec="#c79100", lw=1.5, label="DJI Mic Mini TX"))
ax.set_title("Section Y=0  (width × height)\nside button windows left+right")
ax.set_xlabel("X  width [mm]"); ax.set_ylabel("Z  height [mm]")
ax.legend(loc="upper right", fontsize=8); ax.set_aspect("equal"); ax.grid(alpha=.2)

fig.suptitle("Relevnt case — fit check (yellow = the transmitter)", weight="bold")
fig.tight_layout()
fig.savefig("buaya_case/BUAYA_fit_section.png", dpi=140, bbox_inches="tight")
print("wrote buaya_case/BUAYA_fit_section.png")
