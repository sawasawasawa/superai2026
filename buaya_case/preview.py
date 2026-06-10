#!/usr/bin/env python3
"""Shaded multi-view preview of the Relevnt case STL (headless)."""
import sys
import numpy as np
import trimesh
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

stl = sys.argv[1] if len(sys.argv) > 1 else "buaya_case/BUAYA_DJI_MicMini_Case.stl"
out = sys.argv[2] if len(sys.argv) > 2 else "buaya_case/BUAYA_preview.png"
m = trimesh.load(stl)

tris = m.vertices[m.faces]
n = m.face_normals
base = np.array([0.27, 0.80, 0.42])      # croc green
def shade(light):
    light = np.array(light, float); light /= np.linalg.norm(light)
    inten = np.clip(n @ light, 0, 1) * 0.75 + 0.28
    cols = np.clip(base[None, :] * inten[:, None], 0, 1)
    return np.hstack([cols, np.ones((len(cols), 1))])

views = [("FRONT", 8, -90, (0.3, -1, 0.5)),
         ("3/4",  20, -52, (0.6, -0.8, 0.6)),
         ("SIDE",  6,   0, (1, -0.2, 0.5)),
         ("TOP",  78, -90, (0.2, -0.3, 1))]
fig = plt.figure(figsize=(16, 4.6))
b0, b1 = m.bounds
for i, (name, elev, azim, light) in enumerate(views):
    ax = fig.add_subplot(1, 4, i + 1, projection="3d")
    pc = Poly3DCollection(tris, facecolors=shade(light), linewidths=0, antialiased=False)
    ax.add_collection3d(pc)
    ax.set_xlim(b0[0], b1[0]); ax.set_ylim(b0[1], b1[1]); ax.set_zlim(b0[2], b1[2])
    try: ax.set_box_aspect((b1-b0)[0:3])
    except Exception: pass
    ax.view_init(elev=elev, azim=azim)
    ax.set_title(name, fontsize=12, weight="bold")
    ax.set_axis_off()
fig.suptitle("Relevnt — DJI Mic Mini cute crocodile case", fontsize=13, weight="bold")
fig.tight_layout()
fig.savefig(out, dpi=140, bbox_inches="tight")
print("wrote", out)
