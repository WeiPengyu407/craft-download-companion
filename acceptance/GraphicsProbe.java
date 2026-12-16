import java.nio.ByteBuffer;
import org.lwjgl.glfw.GLFWErrorCallback;
import org.lwjgl.opengl.GL;

import static org.lwjgl.glfw.GLFW.*;
import static org.lwjgl.opengl.GL11.*;

// No Minecraft entry point, accounts, worlds or launcher settings are used here.
public final class GraphicsProbe {
    public static void main(String[] args) {
        var errors = GLFWErrorCallback.createPrint(System.out).set();
        if (!glfwInit()) throw new IllegalStateException("GLFW initialization");
        glfwWindowHint(GLFW_VISIBLE, GLFW_FALSE);
        glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
        glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 2);
        glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
        long w = glfwCreateWindow(128, 96, "CDC GLFW probe", 0L, 0L);
        if (w == 0) {
            glfwTerminate();
            System.exit(42);
        }
        try {
            glfwMakeContextCurrent(w);
            if (!GL.createCapabilities().OpenGL32) throw new IllegalStateException("No OpenGL 3.2");
            System.out.println("Renderer: " + glGetString(GL_RENDERER) + " / " + glGetString(GL_VERSION));
            glClearColor(0.25f, 0.5f, 0.75f, 1);
            glClear(GL_COLOR_BUFFER_BIT);
            ByteBuffer pixel = ByteBuffer.allocateDirect(4);
            glReadPixels(32, 32, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, pixel);
            for (int n = 0; n < 3; n++) {
                if (Math.abs((pixel.get(n) & 255) - (n+1)*64) > 2)
                    throw new IllegalStateException("OpenGL readback mismatch");
            }
            if (glGetError() != GL_NO_ERROR) throw new IllegalStateException("GL error");
            glfwSwapBuffers(w);
            System.out.println("GLFW OpenGL 3.2 core render/readback passed");
        } finally {
            glfwDestroyWindow(w);
            glfwTerminate();
            errors.free();
        }
    }
}
