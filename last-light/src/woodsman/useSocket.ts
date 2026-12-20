import { useFrame } from "@react-three/fiber";
import { useState } from "react";
import type { Object3D } from "three";
import { findSocket, type Entity } from "@spawnite/engine";

/** The socket `name` on `entity`'s drawn body, or null until the body has
 *  hung it: read every frame, since the body hangs its sockets once its
 *  model loads and a new body hangs new ones. A view portals a held or
 *  worn model into it. */
export function useSocket(entity: Entity, name: string): Object3D | null {
    const [socket, setSocket] = useState<Object3D | null>(null);
    useFrame(() => {
        const found = findSocket(entity, name);
        if (found !== socket) setSocket(found);
    });
    return socket;
}
