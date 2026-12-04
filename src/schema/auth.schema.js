import z from "zod";

export const signupSchema = z.object({
    name: z.string().trim().min(3, 'Name must be atleast 3 characters').max(100, 'Name must be atmost 100 characters'),
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(8, 'Password must be atleast 8 characters').max(50, 'Password must be below 50 characters')
})

export const signinSchema = z.object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(1, 'Password should not be empty').max(50, 'Password must be below 50 characters')
})